const mongoose = require('mongoose');
const HrPayRun = require('../models/HrPayRun');
const HrAdvance = require('../models/HrAdvance');
const { HrIncentiveRule, HrIncentiveEntry } = require('../models/HrIncentive');
const { asyncHandler } = require('../../../../middleware/errorHandler');
const { loadSettings, loadPeople, ensureProfile } = require('../../../services/people');
const { logActivity } = require('../../../services/activity');
const { isHrAdminLevel } = require('../../../utils/access');
const { ROLE_FAMILY_KEYS, roleFamilyOf } = require('../../../constants');
const input = require('../../../utils/input');
const { today: todayOf } = require('../../../utils/dates');
const R = require('../rules');
const S = require('../service');

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const money = (value, max = 10000000) => { if (value === '' || value === null || value === undefined) return 0; const n = Number(value); return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n) : undefined; };
const monthParam = (req) => (R.isMonth(req.params.month) ? req.params.month : null);
const historyOf = (run) => (run?.history || []).map((h) => ({ at: h.at, byName: h.byName, from: h.from, to: h.to, note: h.note }));

// The month's payroll as shown: the frozen copy once approved, else worked out now, with the warnings.
const payrollView = async (month, req) => {
  const settings = await loadSettings();
  const run = await HrPayRun.findOne({ month }).lean();
  const status = run?.status || 'Draft';
  const frozen = R.FROZEN_STATUSES.includes(status);
  let lines;
  let totals;
  if (frozen && run.lines?.length) { lines = run.lines; totals = run.totals || S.totalsOf(lines); } else ({ lines, totals } = await S.computePayroll(month, settings));
  return {
    month, label: R.monthLabel(month), started: Boolean(run), status, frozen, history: historyOf(run), lines, totals,
    warnings: { noSalary: lines.filter((l) => l.missing).length, unmarkedDays: lines.reduce((sum, l) => sum + (l.attendance?.unmarked || 0), 0), negative: lines.filter((l) => l.net < 0).length },
    rules: { unmarkedDay: settings.unmarkedDay, pfOn: settings.pfOn, pfRate: settings.pfRate, esiOn: settings.esiOn, esiRate: settings.esiRate, esiCeiling: settings.esiCeiling, lateToHalfDay: settings.lateToHalfDay },
    canApprove: isHrAdminLevel(req.hr.level),
  };
};

// @route GET /api/hr/attendance/payroll/:month
const getPayroll = asyncHandler(async (req, res) => {
  const month = monthParam(req);
  if (!month) return fail(res, 400, 'Choose the month');
  res.json({ success: true, ...(await payrollView(month, req)) });
});

// @route PUT /api/hr/attendance/payroll/:month/adjust/:personId   { bonus, penalty, tds, advance ('' = automatic), note }
const adjustLine = asyncHandler(async (req, res) => {
  const month = monthParam(req);
  if (!month) return fail(res, 400, 'Choose the month');
  const run = (await HrPayRun.findOne({ month })) || new HrPayRun({ month });
  if (run.status !== 'Draft') return fail(res, 409, run.status === 'Verified' ? 'This payroll is verified. Send it back to draft to change it.' : S.FROZEN_MESSAGE(month));
  const body = req.body || {};
  const values = { bonus: money(body.bonus), penalty: money(body.penalty), tds: money(body.tds) };
  if (Object.values(values).some((v) => v === undefined)) return fail(res, 400, 'Amounts must be rupees, 0 or more');
  const advance = body.advance === '' || body.advance === null || body.advance === undefined ? null : money(body.advance);
  if (advance === undefined) return fail(res, 400, 'The advance recovery must be rupees, 0 or more (leave it empty for automatic)');
  const profile = await ensureProfile(req.params.personId, req);
  if (!profile) return fail(res, 404, 'This person was not found');
  const at = run.adjustments.findIndex((a) => String(a.employee) === String(profile._id));
  const next = { employee: profile._id, ...values, advance, note: input.text(body.note, 200) };
  if (at === -1) run.adjustments.push(next); else run.adjustments.set(at, next);
  await run.save();
  logActivity(req, { area: 'payroll', action: 'Pay adjusted', text: `${profile.name} ${R.monthLabel(month)}: bonus ${values.bonus}, penalty ${values.penalty}, TDS ${values.tds}${advance === null ? '' : `, advance ${advance}`}`, refType: 'employee', refId: profile._id });
  res.json({ success: true, ...(await payrollView(month, req)) });
});

// Approving records what each advance recovered this month (oldest first) and closes the ones paid off; reopening
// takes those recoveries back.
const recordRecoveries = async (month, lines) => {
  for (const line of lines) {
    if (!line.profileId || !line.advance) continue;
    const advances = await HrAdvance.find({ employee: line.profileId, date: { $lte: R.monthEnd(month) }, status: 'Active' }).sort({ date: 1 });
    let left = line.advance;
    for (const advance of advances) {
      if (left <= 0) break;
      const owed = R.advanceBalance(advance, month);
      const take = line.advanceManual ? Math.min(left, owed) : Math.min(Number(advance.recoveryPerMonth) || 0, owed, left);
      if (take <= 0) continue;
      advance.recoveries = advance.recoveries.filter((r) => r.month !== month).concat({ month, amount: take });
      if (R.advanceBalance(advance) <= 0) advance.status = 'Closed';
      left -= take;
      await advance.save();
    }
  }
};
const undoRecoveries = async (month) => {
  const advances = await HrAdvance.find({ 'recoveries.month': month });
  for (const advance of advances) {
    advance.recoveries = advance.recoveries.filter((r) => r.month !== month);
    if (R.advanceBalance(advance) > 0) advance.status = 'Active';
    await advance.save();
  }
};

// Moves the pay run to `to`. Returns { error, status } or {}.
const moveRun = async (req, month, to, note = '') => {
  const run = (await HrPayRun.findOne({ month })) || new HrPayRun({ month });
  const from = run.status;
  const admin = isHrAdminLevel(req.hr.level);
  if (!R.canMoveRun(from, to, admin)) {
    if (R.canMoveRun(from, to, true)) return { status: 403, error: to === 'Approved' ? 'Only the HR Admin or the Super Admin approves payroll' : 'Only the HR Admin or the Super Admin can reopen an approved payroll' };
    return { status: 409, error: `Payroll for ${R.monthLabel(month)} is ${from}: it cannot be moved to ${to}` };
  }
  if (to === 'Verified' && month > todayOf().slice(0, 7)) return { status: 400, error: 'A month that has not started cannot be verified' };
  if (to === 'Approved') {
    const { lines, totals } = await S.computePayroll(month, await loadSettings());
    run.lines = lines;
    run.totals = totals;
    await recordRecoveries(month, lines);
  }
  if (from === 'Approved' && to === 'Draft') { run.lines = []; run.totals = null; await undoRecoveries(month); }
  run.status = to;
  run.history.push({ at: new Date(), byName: req.user.name || '', from, to, note: input.text(note, 200) });
  run.markModified('lines');
  await run.save();
  const words = { Verified: 'verified', Approved: 'approved', Paid: 'marked paid', Draft: from === 'Approved' ? 'reopened' : 'sent back to draft' };
  logActivity(req, { area: 'payroll', action: `Payroll ${words[to]}`, text: `Payroll ${R.monthLabel(month)} ${words[to]}`, refType: 'payrun', refId: month });
  return {};
};

// @route POST /api/hr/attendance/payroll/:month/status   { to, note }
const setStatus = asyncHandler(async (req, res) => {
  const month = monthParam(req);
  if (!month) return fail(res, 400, 'Choose the month');
  if (!R.RUN_STATUSES.includes(req.body?.to)) return fail(res, 400, 'Choose the new status');
  const result = await moveRun(req, month, req.body.to, req.body?.note);
  if (result.error) return fail(res, result.status, result.error);
  res.json({ success: true, ...(await payrollView(month, req)) });
});
// @route POST /api/hr/attendance/payroll/:month/approve | /reject   (Owner Control Room approvals; HR Admin only)
const approveRun = asyncHandler(async (req, res) => {
  const month = monthParam(req);
  if (!month) return fail(res, 400, 'Choose the month');
  const result = await moveRun(req, month, 'Approved', req.body?.note);
  if (result.error) return fail(res, result.status, result.error);
  res.json({ success: true, ...(await payrollView(month, req)) });
});
const rejectRun = asyncHandler(async (req, res) => {
  const month = monthParam(req);
  if (!month) return fail(res, 400, 'Choose the month');
  const run = await HrPayRun.findOne({ month }).lean();
  if (run?.status !== 'Verified') return fail(res, 409, 'Only a verified payroll can be sent back');
  const result = await moveRun(req, month, 'Draft', req.body?.note || 'Sent back for changes');
  if (result.error) return fail(res, result.status, result.error);
  res.json({ success: true, ...(await payrollView(month, req)) });
});

// ---------- Incentives ----------
const formatRule = (r) => ({ id: String(r._id), roleFamily: r.roleFamily, roleFamilyName: roleFamilyOf(r.roleFamily).name, metric: r.metric, from: r.from, to: r.to, payout: r.payout, value: r.value, active: r.active !== false, updatedByName: r.updatedByName });
const readRule = (body = {}) => {
  const metric = input.text(body.metric, 80);
  const from = money(body.from, 1e9);
  const to = body.to === '' || body.to === null || body.to === undefined ? 999999 : money(body.to, 1e9);
  const value = Number(body.value);
  if (!ROLE_FAMILY_KEYS.includes(body.roleFamily)) return { error: 'Choose the role family' };
  if (!metric) return { error: 'Name the metric (for example: Package conversions)' };
  if (from === undefined || to === undefined || to < from) return { error: 'From and To are numbers, To not below From' };
  if (!R.PAYOUTS.includes(body.payout)) return { error: 'Choose how it pays' };
  if (!Number.isFinite(value) || value < 0 || (body.payout === 'Percent of value' && value > 100)) return { error: body.payout === 'Percent of value' ? 'The percent is from 0 to 100' : 'The amount must be rupees, 0 or more' };
  return { value: { roleFamily: body.roleFamily, metric, from, to, payout: body.payout, value } };
};

// @route GET /api/hr/attendance/incentives?month=YYYY-MM
const getIncentives = asyncHandler(async (req, res) => {
  const month = R.isMonth(req.query.month) ? req.query.month : todayOf().slice(0, 7);
  const settings = await loadSettings();
  const people = await loadPeople(settings);
  const [rules, entries, frozen] = await Promise.all([HrIncentiveRule.find({}).sort({ roleFamily: 1, metric: 1, from: 1 }).lean(), HrIncentiveEntry.find({ month }).sort({ createdAt: 1 }).lean(), S.isFrozen(month)]);
  const byProfile = new Map(people.filter((p) => p.profileId).map((p) => [p.profileId, p]));
  const payable = [...new Set(entries.map((e) => String(e.employee)))].map((key) => {
    const person = byProfile.get(key);
    const amount = R.incentiveFor({ entries: entries.filter((e) => String(e.employee) === key), rules, roleFamily: person?.roleFamily || 'other' });
    return { profileId: key, personId: person?.id || key, name: person?.name || 'Unknown', amount };
  }).filter((p) => p.amount > 0).sort((a, b) => b.amount - a.amount);
  res.json({
    success: true, month, label: R.monthLabel(month), frozen, rules: rules.map(formatRule), payable,
    entries: entries.map((e) => ({ id: String(e._id), month: e.month, profileId: String(e.employee), personId: byProfile.get(String(e.employee))?.id || String(e.employee), name: byProfile.get(String(e.employee))?.name || 'Unknown', metric: e.metric, achieved: e.achieved, note: e.note, byName: e.byName })),
    metrics: [...new Set(rules.map((r) => r.metric))],
  });
});
const createRule = asyncHandler(async (req, res) => {
  const { value, error } = readRule(req.body);
  if (error) return fail(res, 400, error);
  const rule = await HrIncentiveRule.create({ ...value, updatedByName: req.user.name || '' });
  logActivity(req, { area: 'payroll', action: 'Incentive rule added', text: `${roleFamilyOf(rule.roleFamily).name}: ${rule.metric} ${rule.from}-${rule.to} ${rule.payout} ${rule.value}`, refType: 'incentive-rule', refId: rule._id });
  res.status(201).json({ success: true, rule: formatRule(rule) });
});
const updateRule = asyncHandler(async (req, res) => {
  const rule = mongoose.isValidObjectId(req.params.id) ? await HrIncentiveRule.findById(req.params.id) : null;
  if (!rule) return fail(res, 404, 'This rule was not found');
  if (req.body?.active !== undefined && Object.keys(req.body).length === 1) rule.active = req.body.active === true || req.body.active === 'true';
  else { const { value, error } = readRule({ ...rule.toObject(), ...req.body }); if (error) return fail(res, 400, error); rule.set(value); if (req.body.active !== undefined) rule.active = req.body.active === true || req.body.active === 'true'; }
  rule.updatedByName = req.user.name || '';
  await rule.save();
  logActivity(req, { area: 'payroll', action: 'Incentive rule changed', text: `${rule.metric} (${roleFamilyOf(rule.roleFamily).name})${rule.active ? '' : ': switched off'}`, refType: 'incentive-rule', refId: rule._id });
  res.json({ success: true, rule: formatRule(rule) });
});
// @route POST /api/hr/attendance/incentives/entries   { month, person, metric, achieved, note }
const createEntry = asyncHandler(async (req, res) => {
  const body = req.body || {};
  if (!R.isMonth(body.month)) return fail(res, 400, 'Choose the month');
  if (await S.isFrozen(body.month)) return fail(res, 409, S.FROZEN_MESSAGE(body.month));
  const metric = input.text(body.metric, 80);
  const achieved = Number(body.achieved);
  if (!metric) return fail(res, 400, 'Choose the metric');
  if (!Number.isFinite(achieved) || achieved < 0) return fail(res, 400, 'Achieved must be a number, 0 or more');
  if (!body.person) return fail(res, 400, 'Choose the person');
  const profile = await ensureProfile(body.person, req);
  if (!profile) return fail(res, 404, 'This person was not found');
  const entry = await HrIncentiveEntry.create({ month: body.month, employee: profile._id, metric, achieved, note: input.text(body.note, 300), byName: req.user.name || '' });
  logActivity(req, { area: 'payroll', action: 'Incentive entry added', text: `${profile.name} ${R.monthLabel(body.month)}: ${metric} ${achieved}`, refType: 'employee', refId: profile._id });
  res.status(201).json({ success: true, id: String(entry._id) });
});
const updateEntry = asyncHandler(async (req, res) => {
  const entry = mongoose.isValidObjectId(req.params.id) ? await HrIncentiveEntry.findById(req.params.id) : null;
  if (!entry) return fail(res, 404, 'This entry was not found');
  if (await S.isFrozen(entry.month)) return fail(res, 409, S.FROZEN_MESSAGE(entry.month));
  const body = req.body || {};
  if (body.metric !== undefined) { const metric = input.text(body.metric, 80); if (!metric) return fail(res, 400, 'Choose the metric'); entry.metric = metric; }
  if (body.achieved !== undefined) { const achieved = Number(body.achieved); if (!Number.isFinite(achieved) || achieved < 0) return fail(res, 400, 'Achieved must be a number, 0 or more'); entry.achieved = achieved; }
  if (body.note !== undefined) entry.note = input.text(body.note, 300);
  entry.byName = req.user.name || '';
  await entry.save();
  logActivity(req, { area: 'payroll', action: 'Incentive entry changed', text: `${R.monthLabel(entry.month)}: ${entry.metric} ${entry.achieved}`, refType: 'incentive-entry', refId: entry._id });
  res.json({ success: true });
});

// ---------- Advances ----------
const formatAdvance = (a, person) => ({
  id: String(a._id), profileId: String(a.employee), personId: person?.id || String(a.employee), name: person?.name || 'Unknown', date: a.date, amount: a.amount,
  recoveryPerMonth: a.recoveryPerMonth, reason: a.reason, status: a.status, recovered: a.amount - R.advanceBalance(a), balance: R.advanceBalance(a),
  recoveries: (a.recoveries || []).map((r) => ({ month: r.month, label: R.monthLabel(r.month), amount: r.amount })), byName: a.byName, updatedByName: a.updatedByName,
});
// @route GET /api/hr/attendance/advances
const listAdvances = asyncHandler(async (req, res) => {
  const [advances, people] = await Promise.all([HrAdvance.find({}).sort({ status: 1, date: -1 }).lean(), loadPeople(await loadSettings())]);
  const byProfile = new Map(people.filter((p) => p.profileId).map((p) => [p.profileId, p]));
  res.json({ success: true, advances: advances.map((a) => formatAdvance(a, byProfile.get(String(a.employee)))) });
});
// @route POST /api/hr/attendance/advances   { person, date, amount, recoveryPerMonth, reason }
const createAdvance = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const date = input.day(body.date) || todayOf();
  const amount = money(body.amount);
  const recoveryPerMonth = money(body.recoveryPerMonth);
  if (!body.person) return fail(res, 400, 'Choose the person');
  if (!amount) return fail(res, 400, 'Enter the advance amount');
  if (!recoveryPerMonth) return fail(res, 400, 'Enter how much to recover each month');
  if (recoveryPerMonth > amount) return fail(res, 400, 'The monthly recovery cannot be more than the advance');
  const profile = await ensureProfile(body.person, req);
  if (!profile) return fail(res, 404, 'This person was not found');
  const advance = await HrAdvance.create({ employee: profile._id, date, amount, recoveryPerMonth, reason: input.text(body.reason, 300), byName: req.user.name || '', updatedByName: req.user.name || '' });
  logActivity(req, { area: 'payroll', action: 'Advance given', text: `${profile.name}: ₹${amount}, ₹${recoveryPerMonth} a month`, refType: 'employee', refId: profile._id });
  res.status(201).json({ success: true, advance: formatAdvance(advance.toObject(), { id: req.body.person, name: profile.name }) });
});
// @route PATCH /api/hr/attendance/advances/:id   { recoveryPerMonth, reason, amount, status }
const updateAdvance = asyncHandler(async (req, res) => {
  const advance = mongoose.isValidObjectId(req.params.id) ? await HrAdvance.findById(req.params.id) : null;
  if (!advance) return fail(res, 404, 'This advance was not found');
  const body = req.body || {};
  if (body.amount !== undefined) {
    const amount = money(body.amount);
    if (!amount) return fail(res, 400, 'Enter the advance amount');
    if (advance.recoveries.length) return fail(res, 409, 'Recovery has started: the amount cannot change. Give a new advance for more money.');
    advance.amount = amount;
  }
  if (body.recoveryPerMonth !== undefined) { const r = money(body.recoveryPerMonth); if (!r) return fail(res, 400, 'Enter how much to recover each month'); advance.recoveryPerMonth = r; }
  if (body.reason !== undefined) advance.reason = input.text(body.reason, 300);
  if (body.status !== undefined) {
    if (!['Active', 'Closed'].includes(body.status)) return fail(res, 400, 'Choose Active or Closed');
    // Closing with money still owed writes it off: the HR Admin's decision.
    if (body.status === 'Closed' && R.advanceBalance(advance) > 0 && !isHrAdminLevel(req.hr.level)) return fail(res, 403, `₹${R.advanceBalance(advance)} is still owed. Only the HR Admin or the Super Admin can close it (write it off).`);
    if (body.status === 'Active' && R.advanceBalance(advance) <= 0) return fail(res, 409, 'Nothing is owed on this advance');
    advance.status = body.status;
  }
  advance.updatedByName = req.user.name || '';
  await advance.save();
  logActivity(req, { area: 'payroll', action: 'Advance changed', text: `Advance of ₹${advance.amount}: ${advance.status}, ₹${advance.recoveryPerMonth} a month`, refType: 'advance', refId: advance._id });
  res.json({ success: true });
});

module.exports = { getPayroll, adjustLine, setStatus, approveRun, rejectRun, getIncentives, createRule, updateRule, createEntry, updateEntry, listAdvances, createAdvance, updateAdvance, payrollView };
