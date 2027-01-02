const HrEmployee = require('../../../models/HrEmployee');
const HrKpiEntry = require('../models/HrKpiEntry');
const HrFeedback = require('../models/HrFeedback');
const HrPip = require('../models/HrPip');
const HrIncrement = require('../models/HrIncrement');
const HrPerfDecision = require('../models/HrPerfDecision');
const { asyncHandler } = require('../../../../middleware/errorHandler');
const { logActivity } = require('../../../services/activity');
const { loadSettings, workingPeople } = require('../../../services/people');
const { isHrAdminLevel } = require('../../../utils/access');
const { today, addDays, daysBetween } = require('../../../utils/dates');
const input = require('../../../utils/input');
const { ROLE_FAMILIES } = require('../../../constants');
const { shiftMonth, scalePay } = require('../rules');
const { loadLibrary, peopleIndex, brief, scoresFor, growthFor } = require('../service');
const { fail, validId, profileOf, stampHistory } = require('./common');

const FEEDBACK_TYPES = ['Praise', 'Coaching', 'Improve', 'Warning'];
const OPEN_PIP = ['Active', 'Extended'];
const monthOf = (value) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(String(value || '')) ? value : today().slice(0, 7));
const nameOf = (byProfile, id) => byProfile.get(String(id))?.name || 'Former employee';

// @route GET /api/hr/joining/performance/scores?month=YYYY-MM
const listScores = asyncHandler(async (req, res) => {
  const month = monthOf(req.query.month);
  const settings = await loadSettings();
  const [lib, people] = await Promise.all([loadLibrary(), workingPeople(settings)]);
  const growth = await growthFor(people, month, lib, settings, today());
  const rows = people.map((p) => {
    const g = growth.get(p.profileId);
    const score = g?.current || { overall: null, kpi: null, att: null, fb: null, detail: [] };
    const last = g?.monthScores?.[1] ?? null;
    return { ...brief(p), score, lastMonth: last, change: score.overall !== null && last !== null ? score.overall - last : null, growth: g?.recommendation || { label: 'Not enough data yet', tone: '', reason: 'Log KPIs and attendance for 2 months' } };
  }).sort((a, b) => (b.score.overall ?? -1) - (a.score.overall ?? -1) || a.name.localeCompare(b.name));
  res.json({ success: true, month, rows, weights: { wKpi: settings.wKpi, wAttendance: settings.wAttendance, wFeedback: settings.wFeedback } });
});

// @route GET /api/hr/joining/performance/kpis
const listKpis = asyncHandler(async (req, res) => {
  const settings = await loadSettings();
  const [lib, { byProfile }, entries] = await Promise.all([loadLibrary(), peopleIndex(settings), HrKpiEntry.find({}).sort({ date: -1, createdAt: -1 }).limit(25).lean()]);
  res.json({
    success: true, kpis: lib.kpis, families: ROLE_FAMILIES.map(({ key, name }) => ({ key, name })),
    entries: entries.map((e) => ({ id: String(e._id), person: nameOf(byProfile, e.employee), kpiKey: e.kpiKey, kpiName: lib.kpis.find((k) => k.key === e.kpiKey)?.name || e.kpiName, date: e.date, value: e.value, note: e.note, byName: e.byName })),
    can: { editLibrary: isHrAdminLevel(req.hr.level), deleteEntry: isHrAdminLevel(req.hr.level) },
  });
});

// @route POST /api/hr/joining/performance/kpi-entries   { personId, kpiKey, date, value, note }
const addKpiEntry = asyncHandler(async (req, res) => {
  const lib = await loadLibrary();
  const kpi = lib.kpis.find((k) => k.key === req.body?.kpiKey);
  if (!kpi) return fail(res, 400, 'Choose the KPI');
  const date = input.day(req.body?.date || today());
  if (!date) return fail(res, 400, 'Enter a valid date');
  if (date > today()) return fail(res, 400, 'A KPI value cannot be for a future date');
  const value = Number(req.body?.value);
  if (req.body?.value === '' || req.body?.value === undefined || !Number.isFinite(value) || value < 0) return fail(res, 400, 'Enter the value (a number, 0 or more)');
  const profile = await profileOf(req.body?.personId, req);
  if (!profile) return fail(res, 404, 'Choose the person');
  const entry = await HrKpiEntry.create({ employee: profile._id, kpiKey: kpi.key, kpiName: kpi.name, date, value, note: input.text(req.body?.note, 300), byName: req.user.name || '' });
  logActivity(req, { area: 'performance', action: 'KPI logged', text: `${profile.name}: ${kpi.name} = ${value} on ${date}`, refType: 'employee', refId: profile._id });
  res.status(201).json({ success: true, id: String(entry._id) });
});

// @route DELETE /api/hr/joining/performance/kpi-entries/:id   (HR Admin / Super Admin) a value logged by mistake.
const deleteKpiEntry = asyncHandler(async (req, res) => {
  if (!validId(req.params.id)) return fail(res, 404, 'Entry not found');
  const entry = await HrKpiEntry.findByIdAndDelete(req.params.id);
  if (!entry) return fail(res, 404, 'Entry not found');
  logActivity(req, { area: 'performance', action: 'KPI entry removed', text: `${entry.kpiName} = ${entry.value} on ${entry.date} removed`, refType: 'employee', refId: entry.employee });
  res.json({ success: true });
});

// @route GET /api/hr/joining/performance/feedback
const listFeedback = asyncHandler(async (req, res) => {
  const settings = await loadSettings();
  const [{ byProfile }, list] = await Promise.all([peopleIndex(settings), HrFeedback.find({}).sort({ date: -1, createdAt: -1 }).limit(300).lean()]);
  res.json({ success: true, types: FEEDBACK_TYPES, feedback: list.map((f) => ({ id: String(f._id), to: nameOf(byProfile, f.employee), toId: byProfile.get(String(f.employee))?.id || '', date: f.date, fromName: f.fromName, type: f.type, rating: f.rating, keepDoing: f.keepDoing, improve: f.improve, action: f.action, byName: f.byName })) });
});

// @route POST /api/hr/joining/performance/feedback
const addFeedback = asyncHandler(async (req, res) => {
  const b = req.body || {};
  const date = input.day(b.date || today());
  if (!date || date > today()) return fail(res, 400, 'Enter a valid date (today or earlier)');
  if (!FEEDBACK_TYPES.includes(b.type)) return fail(res, 400, 'Choose the type of feedback');
  const rating = b.rating === '' || b.rating === undefined || b.rating === null ? null : input.wholeNumber(b.rating, 1, 5);
  if (rating === undefined) return fail(res, 400, 'The rating is 1 to 5');
  const keepDoing = input.longText(b.keepDoing, 1000);
  const improve = input.longText(b.improve, 1000);
  if (!keepDoing && !improve) return fail(res, 400, 'Write what to keep doing or what to improve');
  const profile = await profileOf(b.personId, req);
  if (!profile) return fail(res, 404, 'Choose the person');
  await HrFeedback.create({ employee: profile._id, date, fromName: input.text(b.fromName, 100) || req.user.name || '', type: b.type, rating, keepDoing, improve, action: input.longText(b.action, 1000), byName: req.user.name || '' });
  logActivity(req, { area: 'performance', action: 'Feedback given', text: `${b.type} for ${profile.name}`, refType: 'employee', refId: profile._id });
  res.status(201).json({ success: true });
});

// ---------- PIP ----------

const viewPip = (p, byProfile, day) => {
  const ends = addDays(p.start, p.days);
  const last = (p.checkins || []).map((c) => c.date).sort().pop() || '';
  const open = OPEN_PIP.includes(p.status);
  return {
    id: String(p._id), person: brief(byProfile.get(String(p.employee))) || { name: 'Former employee' }, start: p.start, days: p.days, ends, reason: p.reason, goals: p.goals, supervisor: p.supervisor,
    status: p.status, outcome: p.outcome, open, daysLeft: daysBetween(day, ends), lastCheckin: last,
    checkinDue: open && (!last || last <= addDays(day, -7)),
    checkins: (p.checkins || []).map((c) => ({ id: String(c._id), date: c.date, progress: c.progress, rating: c.rating, next: c.next, byName: c.byName })).sort((a, b) => b.date.localeCompare(a.date)),
    startedByName: p.startedByName,
  };
};

// @route GET /api/hr/joining/performance/pips
const listPips = asyncHandler(async (req, res) => {
  const settings = await loadSettings();
  const [{ byProfile }, pips] = await Promise.all([peopleIndex(settings), HrPip.find({}).sort({ createdAt: -1 }).limit(200).lean()]);
  const day = today();
  res.json({ success: true, pipDays: settings.pipDays, pips: pips.map((p) => viewPip(p, byProfile, day)) });
});

const readGoals = (goals) => (Array.isArray(goals) ? goals : String(goals || '').split('\n')).map((g) => input.text(g, 300)).filter(Boolean).slice(0, 20);

// Starts a PIP (used by the form and by approving a performance concern).
const createPip = async (req, profile, { start, days, reason, goals, supervisor }) => {
  if (await HrPip.exists({ employee: profile._id, status: { $in: OPEN_PIP } })) return { error: `${profile.name} already has a PIP in progress` };
  const pip = await HrPip.create({ employee: profile._id, start, days, reason, goals, supervisor, status: 'Active', startedByName: req.user.name || '', updatedByName: req.user.name || '' });
  logActivity(req, { area: 'performance', action: 'PIP started', text: `PIP for ${profile.name}, ${days} days from ${start}`, refType: 'employee', refId: profile._id });
  return { pip };
};

// @route POST /api/hr/joining/performance/pips   { personId, start, days, reason, goals, supervisor }
const startPip = asyncHandler(async (req, res) => {
  const b = req.body || {};
  const settings = await loadSettings();
  const start = input.day(b.start || today());
  if (!start) return fail(res, 400, 'Enter a valid start date');
  const days = input.wholeNumber(b.days === '' || b.days === undefined ? settings.pipDays : b.days, 7, 180);
  if (!days) return fail(res, 400, 'A PIP lasts 7 to 180 days');
  const reason = input.longText(b.reason, 1000);
  const goals = readGoals(b.goals);
  if (!reason) return fail(res, 400, 'Write the reason and the gaps');
  if (!goals.length) return fail(res, 400, 'Write at least one measurable goal (one per line)');
  const profile = await profileOf(b.personId, req);
  if (!profile) return fail(res, 404, 'Choose the person');
  const { error } = await createPip(req, profile, { start, days, reason, goals, supervisor: input.text(b.supervisor, 100) });
  if (error) return fail(res, 400, error);
  res.status(201).json({ success: true, message: 'PIP started. Send the PIP letter and hold weekly check-ins.' });
});

// @route PATCH /api/hr/joining/performance/pips/:id   { status, outcome, days, reason, goals, supervisor }
const updatePip = asyncHandler(async (req, res) => {
  if (!validId(req.params.id)) return fail(res, 404, 'PIP not found');
  const pip = await HrPip.findById(req.params.id);
  if (!pip) return fail(res, 404, 'PIP not found');
  if (!OPEN_PIP.includes(pip.status)) return fail(res, 400, `This PIP is closed (${pip.status})`);
  const b = req.body || {};
  const changes = [];
  if (b.status !== undefined && b.status !== pip.status) {
    if (!['Active', 'Extended', 'Passed', 'Failed'].includes(b.status)) return fail(res, 400, 'Choose the status');
    const outcome = input.longText(b.outcome, 1000);
    if (['Passed', 'Failed'].includes(b.status) && !outcome) return fail(res, 400, 'Write the outcome and the decision');
    pip.status = b.status;
    if (outcome) pip.outcome = outcome;
    changes.push(b.status);
  } else if (b.outcome !== undefined) pip.outcome = input.longText(b.outcome, 1000);
  if (b.days !== undefined) {
    const days = input.wholeNumber(b.days, 7, 365);
    if (!days) return fail(res, 400, 'A PIP lasts 7 to 365 days');
    if (days !== pip.days) { pip.days = days; changes.push(`${days} days`); }
  }
  if (b.reason !== undefined) pip.reason = input.longText(b.reason, 1000);
  if (b.goals !== undefined) { const goals = readGoals(b.goals); if (!goals.length) return fail(res, 400, 'Keep at least one goal'); pip.goals = goals; }
  if (b.supervisor !== undefined) pip.supervisor = input.text(b.supervisor, 100);
  pip.updatedByName = req.user.name || '';
  await pip.save();
  const profile = await HrEmployee.findById(pip.employee).select('name');
  logActivity(req, { area: 'performance', action: 'PIP updated', text: `PIP of ${profile?.name || 'employee'}${changes.length ? `: ${changes.join(', ')}` : ' updated'}`, refType: 'employee', refId: pip.employee });
  res.json({ success: true });
});

// @route POST /api/hr/joining/performance/pips/:id/checkins   { date, progress, rating, next }
const addPipCheckin = asyncHandler(async (req, res) => {
  if (!validId(req.params.id)) return fail(res, 404, 'PIP not found');
  const pip = await HrPip.findById(req.params.id);
  if (!pip) return fail(res, 404, 'PIP not found');
  if (!OPEN_PIP.includes(pip.status)) return fail(res, 400, `This PIP is closed (${pip.status})`);
  const b = req.body || {};
  const date = input.day(b.date || today());
  if (!date || date > today()) return fail(res, 400, 'Enter a valid date (today or earlier)');
  if (date < pip.start) return fail(res, 400, 'A check-in cannot be before the PIP starts');
  const progress = input.longText(b.progress, 1000);
  if (!progress) return fail(res, 400, 'Write the progress against the goals');
  const rating = b.rating === '' || b.rating === undefined || b.rating === null ? null : input.wholeNumber(b.rating, 1, 5);
  if (rating === undefined) return fail(res, 400, 'The rating is 1 to 5');
  pip.checkins.push({ date, progress, rating, next: input.longText(b.next, 500), byName: req.user.name || '' });
  pip.updatedByName = req.user.name || '';
  await pip.save();
  logActivity(req, { area: 'performance', action: 'PIP check-in', text: `PIP check-in on ${date}`, refType: 'employee', refId: pip.employee });
  res.status(201).json({ success: true });
});

// ---------- Increments and growth ----------

// @route GET /api/hr/joining/performance/increments
const listIncrements = asyncHandler(async (req, res) => {
  const month = today().slice(0, 7);
  const settings = await loadSettings();
  const [lib, people] = await Promise.all([loadLibrary(), workingPeople(settings)]);
  const [growth, increments] = await Promise.all([growthFor(people, month, lib, settings, today()), HrIncrement.find({}).sort({ createdAt: -1 }).limit(200).lean()]);
  const { byProfile } = await peopleIndex(settings);
  const pending = new Map(increments.filter((i) => i.status === 'Proposed').map((i) => [String(i.employee), i]));
  const months = [month, shiftMonth(month, -1), shiftMonth(month, -2)];
  res.json({
    success: true, months, incrementMonths: settings.incrementMonths, minTenureMonths: settings.minTenureMonths,
    rows: people.map((p) => {
      const g = growth.get(p.profileId);
      const prop = pending.get(p.profileId);
      return { ...brief(p), ctc: p.pay.ctc, tenureMonths: p.joiningDate ? Math.max(0, Math.floor(daysBetween(p.joiningDate, today()) / 30.44)) : null, lastChange: g?.lastChange || '', lastChangeIsIncrement: Boolean(g?.lastChangeIsIncrement), monthsSinceChange: g?.monthsSinceChange ?? null, monthScores: g?.monthScores || [null, null, null], recommendation: g?.recommendation || { label: 'Not enough data yet', tone: '', reason: '' }, pending: prop ? { id: String(prop._id), toCtc: prop.toCtc, effectiveFrom: prop.effectiveFrom } : null };
    }).sort((a, b) => a.name.localeCompare(b.name)),
    history: increments.map((i) => ({ id: String(i._id), person: nameOf(byProfile, i.employee), fromCtc: i.fromCtc, toCtc: i.toCtc, effectiveFrom: i.effectiveFrom, reason: i.reason, status: i.status, proposedByName: i.proposedByName, decidedByName: i.decidedByName, decisionNote: i.decisionNote })),
    can: { decide: isHrAdminLevel(req.hr.level) },
  });
});

// @route POST /api/hr/joining/performance/increments   { personId, toCtc, effectiveFrom, reason }   HR proposes.
const proposeIncrement = asyncHandler(async (req, res) => {
  const b = req.body || {};
  const toCtc = Math.round(Number(b.toCtc));
  if (!Number.isFinite(toCtc) || toCtc <= 0 || toCtc > 10000000) return fail(res, 400, 'Enter the new monthly CTC in rupees');
  const effectiveFrom = input.day(b.effectiveFrom || today());
  if (!effectiveFrom) return fail(res, 400, 'Enter a valid date from which it applies');
  const reason = input.longText(b.reason, 1000);
  if (!reason) return fail(res, 400, 'Write why (score, role change, market)');
  const profile = await profileOf(b.personId, req);
  if (!profile) return fail(res, 404, 'Choose the person');
  if (profile.status === 'exited') return fail(res, 400, `${profile.name} has exited`);
  if (await HrIncrement.exists({ employee: profile._id, status: 'Proposed' })) return fail(res, 400, `${profile.name} already has a salary change waiting for approval`);
  const fromCtc = profile.pay?.ctc || 0;
  if (toCtc === fromCtc) return fail(res, 400, 'The new CTC is the same as the current one');
  await HrIncrement.create({ employee: profile._id, fromCtc, toCtc, effectiveFrom, reason, proposedByName: req.user.name || '' });
  logActivity(req, { area: 'performance', action: 'Salary change proposed', text: `${profile.name}: ₹${fromCtc} → ₹${toCtc} from ${effectiveFrom}`, refType: 'employee', refId: profile._id });
  res.status(201).json({ success: true, message: 'Proposed. It now waits for the HR Admin or the Super Admin.' });
});

// @route POST /api/hr/joining/performance/increments/:id/approve | /reject   (HR Admin / Super Admin) { note }
const decideIncrement = (approve) => asyncHandler(async (req, res) => {
  if (!validId(req.params.id)) return fail(res, 404, 'Salary change not found');
  const inc = await HrIncrement.findById(req.params.id);
  if (!inc) return fail(res, 404, 'Salary change not found');
  if (inc.status !== 'Proposed') return fail(res, 400, `Already ${inc.status.toLowerCase()}`);
  const note = input.text(req.body?.note, 500);
  if (!approve && !note) return fail(res, 400, 'Write why it is not approved');
  const profile = await HrEmployee.findById(inc.employee);
  if (!profile) return fail(res, 404, 'This person was not found');
  Object.assign(inc, { status: approve ? 'Approved' : 'Rejected', decidedByName: req.user.name || '', decidedAt: new Date(), decisionNote: note });
  if (approve) {
    profile.pay = scalePay(profile.pay?.toObject ? profile.pay.toObject() : profile.pay || {}, inc.toCtc);
    stampHistory(profile, req, [`Salary changed from ₹${inc.fromCtc} to ₹${inc.toCtc} (from ${inc.effectiveFrom})`]);
    await profile.save();
  }
  await inc.save();
  logActivity(req, { area: 'performance', action: approve ? 'Salary change approved' : 'Salary change rejected', text: `${profile.name}: ₹${inc.fromCtc} → ₹${inc.toCtc}`, refType: 'employee', refId: profile._id });
  res.json({ success: true, message: approve ? `Approved. ${profile.name}'s salary is now ₹${inc.toCtc} a month. Send the increment letter.` : 'Not approved.' });
});

// @route POST /api/hr/joining/performance/concerns/:id/approve   (HR Admin / Super Admin) start a PIP for a low score.
const approveConcern = asyncHandler(async (req, res) => {
  const settings = await loadSettings();
  const profile = await profileOf(req.params.id, req);
  if (!profile) return fail(res, 404, 'This person was not found');
  const reason = input.longText(req.body?.reason, 1000) || 'Average performance score below 60 over the last months';
  const goals = readGoals(req.body?.goals);
  const { error } = await createPip(req, profile, { start: today(), days: settings.pipDays, reason, goals: goals.length ? goals : ['Bring the monthly performance score to 70 or more'], supervisor: input.text(req.body?.supervisor, 100) });
  if (error) return fail(res, 400, error);
  res.json({ success: true, message: `PIP started for ${profile.name}. Set the goals in Performance & Growth > PIP.` });
});

// @route POST /api/hr/joining/performance/reviews/:kind/:id/dismiss   (HR Admin / Super Admin) not this month.
const dismissReview = asyncHandler(async (req, res) => {
  const kind = req.params.kind === 'increment' ? 'increment_review' : req.params.kind === 'concern' ? 'pip_concern' : '';
  if (!kind) return fail(res, 404, 'Unknown review');
  const profile = await profileOf(req.params.id, req);
  if (!profile) return fail(res, 404, 'This person was not found');
  const month = today().slice(0, 7);
  await HrPerfDecision.updateOne({ employee: profile._id, kind, month }, { $set: { note: input.text(req.body?.note, 500), byName: req.user.name || '' } }, { upsert: true });
  logActivity(req, { area: 'performance', action: 'Review set aside', text: `${kind === 'pip_concern' ? 'Performance concern' : 'Increment review'} for ${profile.name} set aside for ${month}`, refType: 'employee', refId: profile._id });
  res.json({ success: true, message: 'Set aside for this month.' });
});

module.exports = {
  listScores, listKpis, addKpiEntry, deleteKpiEntry, listFeedback, addFeedback, listPips, startPip, updatePip, addPipCheckin,
  listIncrements, proposeIncrement, approveIncrement: decideIncrement(true), rejectIncrement: decideIncrement(false), approveConcern, dismissReview, scoresFor,
};
