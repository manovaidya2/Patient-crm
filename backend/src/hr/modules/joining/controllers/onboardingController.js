const User = require('../../../../models/User');
const HrEmployee = require('../../../models/HrEmployee');
const HrOnboarding = require('../models/HrOnboarding');
const HrTrp = require('../models/HrTrp');
const HrProbation = require('../models/HrProbation');
const HrJoiningLibrary = require('../models/HrJoiningLibrary');
const D = require('../defaults');
const { asyncHandler } = require('../../../../middleware/errorHandler');
const { logActivity } = require('../../../services/activity');
const { loadSettings, findPerson } = require('../../../services/people');
const { buildPerson } = require('../../../utils/person');
const { buildReport } = require('../probationReport');
const { isHrAdminLevel } = require('../../../utils/access');
const { today, addDays } = require('../../../utils/dates');
const input = require('../../../utils/input');
const { ROLE_FAMILIES } = require('../../../constants');
const { trpScore, probationInfo, onboardingProgress, shiftMonth } = require('../rules');
const { loadLibrary, readLibraryPart, peopleIndex, brief, isJoiner, scoresFor } = require('../service');
const { fail, validId, profileOf, stampHistory } = require('./common');

const LIBRARY_PARTS = ['onbItems', 'trpCrit', 'trpNot', 'skills', 'kpis'];
// Every list is the HR Admin's to change, except the skills of the skills matrix (any HR).
const ADMIN_PARTS = ['onbItems', 'trpCrit', 'trpNot', 'kpis'];
const PART_NAMES = { onbItems: 'Onboarding checklist', trpCrit: 'TRP criteria', trpNot: 'Not-selected conditions', skills: 'Skills in the matrix', kpis: 'KPI library' };

// @route GET /api/hr/joining/library
const getLibrary = asyncHandler(async (req, res) => {
  const lib = await loadLibrary();
  res.json({
    success: true,
    library: { onbItems: lib.onbItems, trpCrit: lib.trpCrit, trpNot: lib.trpNot, skills: lib.skills, kpis: lib.kpis, updatedByName: lib.updatedByName || '' },
    trpDay1: D.TRP_DAY1, trpRole: D.TRP_ROLE, families: ROLE_FAMILIES.map(({ key, name }) => ({ key, name })),
    can: { editLibrary: isHrAdminLevel(req.hr.level), editSkills: true },
  });
});

// @route PUT /api/hr/joining/library/:part   { list }
const saveLibraryPart = asyncHandler(async (req, res) => {
  const { part } = req.params;
  if (!LIBRARY_PARTS.includes(part)) return fail(res, 404, 'Unknown list');
  if (ADMIN_PARTS.includes(part) && !isHrAdminLevel(req.hr.level)) return fail(res, 403, 'Only the HR Admin or the Super Admin can change this list');
  const lib = await loadLibrary();
  const { value, error } = readLibraryPart(part, req.body?.list, lib[part]);
  if (error) return fail(res, 400, error);
  const saved = await HrJoiningLibrary.findOneAndUpdate({ key: 'main' }, { $set: { [part]: value, updatedByName: req.user.name || '' } }, { new: true, runValidators: true }).lean();
  logActivity(req, { area: 'joining', action: 'List changed', text: `${PART_NAMES[part]} updated (${value.length} lines)` });
  res.json({ success: true, list: saved[part] });
});

// ---------- Onboarding checklist ----------

// @route GET /api/hr/joining/onboarding
const listOnboarding = asyncHandler(async (req, res) => {
  const [settings, lib] = await Promise.all([loadSettings(), loadLibrary()]);
  const { all } = await peopleIndex(settings);
  const day = today();
  const joiners = all.filter((p) => isJoiner(p, day));
  const ticks = await HrOnboarding.find({ employee: { $in: joiners.map((p) => p.profileId) } }).lean();
  const byEmployee = new Map(ticks.map((t) => [String(t.employee), t.done]));
  res.json({
    success: true,
    items: lib.onbItems,
    joiners: joiners
      .map((p) => {
        const done = byEmployee.get(p.profileId) || [];
        return { ...brief(p), done: done.map((d) => ({ key: d.key, at: d.at, byName: d.byName })), progress: onboardingProgress(lib.onbItems, done.map((d) => d.key)) };
      })
      .sort((a, b) => String(b.joiningDate).localeCompare(String(a.joiningDate))),
    can: { editLibrary: isHrAdminLevel(req.hr.level) },
  });
});

// @route POST /api/hr/joining/onboarding/:id/items/:key   { done }
const tickOnboarding = asyncHandler(async (req, res) => {
  const lib = await loadLibrary();
  const item = lib.onbItems.find((i) => i.key === req.params.key);
  if (!item) return fail(res, 404, 'This checklist item is no longer in the list. Reload the page.');
  const profile = await profileOf(req.params.id, req);
  if (!profile) return fail(res, 404, 'This person was not found');
  const done = req.body?.done === true || req.body?.done === 'true';
  // Taken off first, so an item is never ticked twice.
  await HrOnboarding.updateOne({ employee: profile._id }, { $pull: { done: { key: item.key } } }, { upsert: true });
  if (done) await HrOnboarding.updateOne({ employee: profile._id }, { $push: { done: { key: item.key, at: new Date(), byName: req.user.name || '' } } });
  const record = await HrOnboarding.findOne({ employee: profile._id }).lean();
  logActivity(req, { area: 'onboarding', action: done ? 'Checklist ticked' : 'Checklist unticked', text: `${profile.name}: ${item.task}`, refType: 'employee', refId: profile._id });
  res.json({ success: true, done: (record?.done || []).map((d) => ({ key: d.key, at: d.at, byName: d.byName })), progress: onboardingProgress(lib.onbItems, (record?.done || []).map((d) => d.key)) });
});

// ---------- TRP ----------

const viewTrp = (record, person, lib, settings) => {
  const ratings = Object.fromEntries((record.ratings || []).map((r) => [r.key, r.rating]));
  return {
    id: String(record._id), person: brief(person), start: record.start, ratings, notes: record.notes || '',
    score: trpScore(lib.trpCrit, ratings, settings),
    decision: record.decision, decidedOn: record.decidedOn, decidedByName: record.decidedByName, decisionNote: record.decisionNote,
    pctAtDecision: record.pctAtDecision, locked: ['Select', 'Not selected'].includes(record.decision),
    ends: record.start ? addDays(record.start, Math.max(settings.trpDays - 1, 0)) : '',
  };
};

// New hires (from an accepted offer, or joined in the last 14 days) on probation get their TRP when HR opens it.
const startMissingTrps = async (people, req) => {
  const day = today();
  const candidates = people.filter((p) => p.profileId && p.status === 'probation' && (p.candidateId || (p.joiningDate && p.joiningDate >= addDays(day, -14))));
  if (!candidates.length) return;
  const existing = new Set((await HrTrp.find({ employee: { $in: candidates.map((p) => p.profileId) } }).select('employee').lean()).map((t) => String(t.employee)));
  const missing = candidates.filter((p) => !existing.has(p.profileId));
  if (!missing.length) return;
  await HrTrp.insertMany(missing.map((p) => ({ employee: p.profileId, start: p.joiningDate || day, startedByName: 'Started on joining' })));
  missing.forEach((p) => logActivity(req, { area: 'onboarding', action: 'TRP started', text: `TRP started for ${p.name}`, refType: 'employee', refId: p.profileId }));
};

// @route GET /api/hr/joining/trp
const listTrp = asyncHandler(async (req, res) => {
  const [settings, lib] = await Promise.all([loadSettings(), loadLibrary()]);
  const { all, byProfile } = await peopleIndex(settings);
  await startMissingTrps(all, req);
  const records = await HrTrp.find({}).sort({ createdAt: -1 }).limit(300).lean();
  const withTrp = new Set(records.map((r) => String(r.employee)));
  res.json({
    success: true,
    criteria: lib.trpCrit, trpNot: lib.trpNot, trpDay1: D.TRP_DAY1, trpRole: D.TRP_ROLE,
    families: ROLE_FAMILIES.map(({ key, name }) => ({ key, name })),
    thresholds: { trpSelect: settings.trpSelect, trpExtend: settings.trpExtend, trpDays: settings.trpDays },
    records: records.filter((r) => byProfile.has(String(r.employee))).map((r) => viewTrp(r, byProfile.get(String(r.employee)), lib, settings)),
    // People on probation without a TRP yet (started by hand).
    startable: all.filter((p) => p.profileId && p.status === 'probation' && !withTrp.has(p.profileId)).map(brief),
    can: { editLibrary: isHrAdminLevel(req.hr.level), switchOffLogin: isHrAdminLevel(req.hr.level) },
  });
});

// @route POST /api/hr/joining/trp   { personId, start }
const startTrp = asyncHandler(async (req, res) => {
  const start = input.day(req.body?.start || today());
  if (!start) return fail(res, 400, 'Enter a valid start date');
  const profile = await profileOf(req.body?.personId, req);
  if (!profile) return fail(res, 404, 'Choose the person');
  if (profile.status === 'exited') return fail(res, 400, `${profile.name} has exited`);
  if (await HrTrp.exists({ employee: profile._id, decision: { $in: ['', 'Extend'] } })) return fail(res, 400, `${profile.name} already has a TRP without a final decision`);
  const record = await HrTrp.create({ employee: profile._id, start, startedByName: req.user.name || '' });
  logActivity(req, { area: 'onboarding', action: 'TRP started', text: `TRP started for ${profile.name} on ${start}`, refType: 'employee', refId: profile._id });
  res.status(201).json({ success: true, id: String(record._id) });
});

// @route PUT /api/hr/joining/trp/:id/ratings   { ratings: { key: 1..5 | null }, notes? }
const rateTrp = asyncHandler(async (req, res) => {
  if (!validId(req.params.id)) return fail(res, 404, 'TRP not found');
  const record = await HrTrp.findById(req.params.id);
  if (!record) return fail(res, 404, 'TRP not found');
  if (['Select', 'Not selected'].includes(record.decision)) return fail(res, 400, `The TRP is decided (${record.decision}); its ratings cannot change`);
  const [settings, lib] = await Promise.all([loadSettings(), loadLibrary()]);
  const sent = req.body?.ratings || {};
  const map = Object.fromEntries((record.ratings || []).map((r) => [r.key, r.rating]));
  for (const [key, value] of Object.entries(sent)) {
    if (!lib.trpCrit.some((c) => c.key === key)) return fail(res, 400, 'A criterion is no longer in the list. Reload the page.');
    if (value === null || value === '') { delete map[key]; continue; }
    const rating = Number(value);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return fail(res, 400, 'Ratings are 1 to 5');
    map[key] = rating;
  }
  record.ratings = Object.entries(map).map(([key, rating]) => ({ key, rating }));
  if (req.body?.notes !== undefined) record.notes = input.longText(req.body.notes, 1000);
  await record.save();
  const person = (await peopleIndex(settings)).byProfile.get(String(record.employee));
  res.json({ success: true, record: viewTrp(record.toObject(), person, lib, settings) });
});

// @route POST /api/hr/joining/trp/:id/decision   { decision, note, switchOffLogin }
const decideTrp = asyncHandler(async (req, res) => {
  if (!validId(req.params.id)) return fail(res, 404, 'TRP not found');
  const decision = req.body?.decision;
  if (!['Select', 'Extend', 'Not selected'].includes(decision)) return fail(res, 400, 'Choose Select, Extend or Not selected');
  const record = await HrTrp.findById(req.params.id);
  if (!record) return fail(res, 404, 'TRP not found');
  if (['Select', 'Not selected'].includes(record.decision)) return fail(res, 400, `This TRP is already decided: ${record.decision}`);
  const switchOff = req.body?.switchOffLogin === true;
  if (switchOff && !isHrAdminLevel(req.hr.level)) return fail(res, 403, 'Only the HR Admin or the Super Admin can switch off a login');
  const profile = await HrEmployee.findById(record.employee);
  if (!profile) return fail(res, 404, 'This person was not found');
  const [settings, lib] = await Promise.all([loadSettings(), loadLibrary()]);
  const ratings = Object.fromEntries((record.ratings || []).map((r) => [r.key, r.rating]));
  const score = trpScore(lib.trpCrit, ratings, settings);
  if (decision !== 'Extend' && !score.complete) return fail(res, 400, `Rate every criterion before deciding (${score.rated} of ${score.total} rated)`);
  const note = input.longText(req.body?.note, 1000);
  if (decision === 'Not selected' && !note) return fail(res, 400, 'Write why the person is not selected');
  const day = today();

  let loginNote = '';
  if (decision === 'Not selected') {
    profile.set({ status: 'exited', exitDate: day });
    stampHistory(profile, req, [`TRP not selected on ${day}${note ? `: ${note}` : ''}`]);
    if (switchOff && profile.user) {
      const user = await User.findById(profile.user);
      if (user && user.isActive && user.role !== 'superadmin' && user.role !== 'admin') {
        Object.assign(user, { isActive: false, deactivatedAt: new Date(), deactivatedByName: req.user.name || '' });
        await user.save();
        try { require('../../../../utils/sessionGuard').dropOtherSockets(req.app?.get?.('io'), user._id); } catch { /* live sign-out is optional */ }
        loginNote = ' Login switched off.';
      } else if (user && ['superadmin', 'admin'].includes(user.role)) {
        return fail(res, 400, 'This login cannot be switched off from HR');
      }
    }
    await profile.save();
  } else if (decision === 'Select' && profile.status !== 'exited') {
    if (profile.status !== 'probation') profile.status = 'probation';
    stampHistory(profile, req, [`TRP selected on ${day}`]);
    await profile.save();
  }
  Object.assign(record, { decision, decidedOn: day, decidedByName: req.user.name || '', decisionNote: note, pctAtDecision: score.pct, suggestionAtDecision: score.suggestion });
  await record.save();
  logActivity(req, { area: 'onboarding', action: 'TRP decision', text: `TRP ${decision.toLowerCase()}: ${profile.name}${score.pct !== null ? ` (${score.pct}%)` : ''}.${loginNote}`, refType: 'employee', refId: profile._id });
  const message = { Select: 'Selected. Finish the onboarding checklist and send the appointment letter.', Extend: 'TRP extended: send the extension message.', 'Not selected': `Not selected: send the outcome message.${loginNote}` }[decision];
  res.json({ success: true, message });
});

// ---------- Probation ----------

// @route GET /api/hr/joining/probation
const listProbation = asyncHandler(async (req, res) => {
  const settings = await loadSettings();
  const lib = await loadLibrary();
  const { all } = await peopleIndex(settings);
  const day = today();
  const people = all.filter((p) => p.profileId && p.status === 'probation' && !p.excluded);
  const [records, scores] = await Promise.all([
    HrProbation.find({ employee: { $in: people.map((p) => p.profileId) } }).lean(),
    scoresFor(people, [day.slice(0, 7), shiftMonth(day.slice(0, 7), -1)], lib, settings),
  ]);
  const byEmployee = new Map(records.map((r) => [String(r.employee), r]));
  const rows = people.map((p) => {
    const record = byEmployee.get(p.profileId) || {};
    const s = scores.get(p.profileId) || {};
    const scoreNow = s[day.slice(0, 7)]?.overall ?? s[shiftMonth(day.slice(0, 7), -1)]?.overall ?? null;
    const reviews = (record.reviews || []).map((r) => ({ id: String(r._id), day: r.day, date: r.date, rating: r.rating, note: r.note, recommendation: r.recommendation, byName: r.byName }));
    return { ...brief(p), info: probationInfo(p.joiningDate, record, settings, day), extendedUntil: record.extendedUntil || '', reviews, scoreNow, confirmRecommended: reviews.length > 0 && reviews[reviews.length - 1].recommendation === 'Confirm' };
  }).sort((a, b) => String(a.info.ends || '9').localeCompare(String(b.info.ends || '9')));
  res.json({ success: true, rows, probationDays: settings.probationDays, noticeProbationDays: settings.noticeProbationDays, can: { confirm: isHrAdminLevel(req.hr.level), exit: isHrAdminLevel(req.hr.level) } });
});

// @route GET /api/hr/joining/probation/:id/report
// Everything recorded in one person's probation period (reviews, TRP, checklist, attendance, scores, feedback...).
const probationReport = asyncHandler(async (req, res) => {
  const found = await findPerson(req.params.id);
  if (!found?.profile) return fail(res, 404, 'This person has no HR record yet, so there is no probation report');
  const settings = await loadSettings();
  const person = buildPerson({ user: found.user, profile: found.profile.toObject(), settings });
  const report = await buildReport({ person, settings, today: today() });
  res.json({ success: true, report, can: { confirm: isHrAdminLevel(req.hr.level) && person.status === 'probation' } });
});

const probationProfile = async (req, res) => {
  const profile = await profileOf(req.params.id, req);
  if (!profile) { fail(res, 404, 'This person was not found'); return null; }
  if (profile.status !== 'probation') { fail(res, 400, `${profile.name} is not on probation`); return null; }
  return profile;
};

// @route POST /api/hr/joining/probation/:id/reviews   { day, rating, note, recommendation }
const addProbationReview = asyncHandler(async (req, res) => {
  const profile = await probationProfile(req, res);
  if (!profile) return undefined;
  const reviewDay = input.wholeNumber(req.body?.day, 1, 400);
  if (!reviewDay) return fail(res, 400, 'Choose which review this is (day 30, 60 or 90)');
  const rating = req.body?.rating === '' || req.body?.rating === undefined || req.body?.rating === null ? null : input.wholeNumber(req.body.rating, 1, 5);
  if (rating === undefined) return fail(res, 400, 'The rating is 1 to 5');
  const recommendation = ['Confirm', 'Extend', 'Exit', 'Continue'].includes(req.body?.recommendation) ? req.body.recommendation : 'Continue';
  const note = input.longText(req.body?.note, 1000);
  if (!note) return fail(res, 400, 'Write what was discussed in the review');
  await HrProbation.updateOne({ employee: profile._id }, { $push: { reviews: { day: reviewDay, date: today(), rating, note, recommendation, byName: req.user.name || '' } } }, { upsert: true });
  logActivity(req, { area: 'onboarding', action: 'Probation review', text: `Day ${reviewDay} review for ${profile.name}: ${recommendation}`, refType: 'employee', refId: profile._id });
  res.status(201).json({ success: true, message: recommendation === 'Confirm' ? 'Review saved. The confirmation now waits for the HR Admin.' : 'Review saved.' });
});

// @route POST /api/hr/joining/probation/:id/confirm   (HR Admin / Super Admin) { date? }
const confirmProbation = asyncHandler(async (req, res) => {
  const profile = await probationProfile(req, res);
  if (!profile) return undefined;
  const date = input.day(req.body?.date || today());
  if (!date) return fail(res, 400, 'Enter a valid confirmation date');
  if (profile.joiningDate && date < profile.joiningDate) return fail(res, 400, 'The confirmation date cannot be before the joining date');
  profile.set({ status: 'active', confirmationDate: date });
  stampHistory(profile, req, [`Probation confirmed from ${date}`]);
  await profile.save();
  await HrProbation.updateOne({ employee: profile._id }, { $set: { outcome: 'Confirmed', outcomeOn: date, outcomeByName: req.user.name || '' } }, { upsert: true });
  logActivity(req, { area: 'onboarding', action: 'Probation confirmed', text: `${profile.name} confirmed from ${date}`, refType: 'employee', refId: profile._id });
  res.json({ success: true, message: `${profile.name} is confirmed. Send the confirmation letter.` });
});

// @route POST /api/hr/joining/probation/:id/extend   { days } or { until }
const extendProbation = asyncHandler(async (req, res) => {
  const profile = await probationProfile(req, res);
  if (!profile) return undefined;
  const settings = await loadSettings();
  const record = await HrProbation.findOne({ employee: profile._id }).lean();
  const currentEnd = record?.extendedUntil || (profile.joiningDate ? addDays(profile.joiningDate, settings.probationDays) : today());
  let until = req.body?.until ? input.day(req.body.until) : null;
  if (!until) {
    const days = input.wholeNumber(req.body?.days ?? 30, 1, 180);
    if (!days) return fail(res, 400, 'Extend by 1 to 180 days');
    until = addDays(currentEnd > today() ? currentEnd : today(), days);
  }
  if (!until || until <= today()) return fail(res, 400, 'The new end date must be after today');
  await HrProbation.updateOne({ employee: profile._id }, { $set: { extendedUntil: until, extendedByName: req.user.name || '' } }, { upsert: true });
  stampHistory(profile, req, [`Probation extended to ${until}`]);
  await profile.save();
  logActivity(req, { area: 'onboarding', action: 'Probation extended', text: `${profile.name}: probation extended to ${until}`, refType: 'employee', refId: profile._id });
  res.json({ success: true, message: `Probation extended to ${until}. Send the extension letter.` });
});

// @route POST /api/hr/joining/probation/:id/exit   (HR Admin / Super Admin) { note }
// Probation not confirmed: the person goes on notice (probation notice days); Exit Management takes it from there.
const exitProbation = asyncHandler(async (req, res) => {
  const profile = await probationProfile(req, res);
  if (!profile) return undefined;
  const note = input.longText(req.body?.note, 1000);
  if (!note) return fail(res, 400, 'Write why probation is not confirmed');
  const settings = await loadSettings();
  const lastDay = addDays(today(), settings.noticeProbationDays);
  profile.set({ status: 'notice', exitDate: lastDay });
  stampHistory(profile, req, [`Probation not confirmed: ${note}. Last working day ${lastDay}`]);
  await profile.save();
  await HrProbation.updateOne({ employee: profile._id }, { $set: { outcome: 'Exited', outcomeOn: today(), outcomeByName: req.user.name || '' } }, { upsert: true });
  logActivity(req, { area: 'onboarding', action: 'Probation not confirmed', text: `${profile.name}: probation not confirmed, last working day ${lastDay}`, refType: 'employee', refId: profile._id });
  res.json({ success: true, message: `${profile.name} is on notice until ${lastDay}. Open the exit in Exit Management.` });
});

module.exports = {
  getLibrary, saveLibraryPart, listOnboarding, tickOnboarding, listTrp, startTrp, rateTrp, decideTrp,
  listProbation, probationReport, addProbationReview, confirmProbation, extendProbation, exitProbation, viewTrp,
};
