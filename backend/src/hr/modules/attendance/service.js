// Reading attendance, leave and payroll data. Other modules use attendancePercent / monthSummary.
const mongoose = require('mongoose');
const HrAttendance = require('./models/HrAttendance');
const HrLeave = require('./models/HrLeave');
const HrPayRun = require('./models/HrPayRun');
const HrAdvance = require('./models/HrAdvance');
const { HrIncentiveRule, HrIncentiveEntry } = require('./models/HrIncentive');
const { loadSettings, loadPeople, findPerson } = require('../../services/people');
const { buildPerson } = require('../../utils/person');
const { today: todayOf } = require('../../utils/dates');
const R = require('./rules');

const idOf = (value) => (value ? String(value._id || value) : '');
const holidaySet = (settings) => new Set((settings.holidays || []).map((h) => h.date));
// The weekly off to use for a person (their own, else the office's).
const weeklyOffOf = (person, settings) => (Number.isInteger(person.weeklyOff) ? person.weeklyOff : settings.weeklyOff);

// People on the register between two days: not set aside, joined by `to`, not gone before `from`.
const peopleBetween = (people, from, to) => people.filter((p) => !p.excluded
  && (!p.joiningDate || p.joiningDate <= to)
  && (p.status !== 'exited' || (p.exitDate && p.exitDate >= from))
  && (!p.exitDate || p.exitDate >= from));

// Months (of the list) whose payroll is approved or paid: their attendance and pay inputs are frozen.
const frozenMonths = async (months) => {
  const list = [...new Set(months.filter(Boolean))];
  if (!list.length) return new Set();
  const runs = await HrPayRun.find({ month: { $in: list }, status: { $in: R.FROZEN_STATUSES } }).select('month').lean();
  return new Set(runs.map((run) => run.month));
};
const isFrozen = async (month) => (await frozenMonths([month])).has(month);
const FROZEN_MESSAGE = (month) => `Payroll for ${R.monthLabel(month)} is approved, so that month is locked. The HR Admin can reopen the payroll to change it.`;

// Marks of these HR records between two days: Map(profileId -> Map(day -> mark)).
const marksFor = async (profileIds, from, to) => {
  const ids = profileIds.filter((id) => mongoose.isValidObjectId(id));
  const out = new Map(ids.map((id) => [String(id), new Map()]));
  if (!ids.length) return out;
  const rows = await HrAttendance.find({ employee: { $in: ids }, date: { $gte: from, $lte: to } }).select('-history').lean();
  const leaveIds = [...new Set(rows.map((row) => idOf(row.leave)).filter(Boolean))];
  const leaves = new Map((leaveIds.length ? await HrLeave.find({ _id: { $in: leaveIds } }).select('type typeName from to halfDay').lean() : []).map((l) => [idOf(l), l]));
  rows.forEach((row) => {
    const key = String(row.employee);
    if (!out.has(key)) out.set(key, new Map());
    out.get(key).set(row.date, {
      id: idOf(row), code: row.code, half: row.half, inTime: row.inTime, outTime: row.outTime, source: row.source, note: row.note, byName: row.byName, leave: idOf(row.leave), updatedAt: row.updatedAt,
      leaveType: leaves.get(idOf(row.leave))?.type || '', leaveName: leaves.get(idOf(row.leave))?.typeName || '', leaveFrom: leaves.get(idOf(row.leave))?.from || '', leaveTo: leaves.get(idOf(row.leave))?.to || '',
      lunchOut: row.lunchOut || '', lunchIn: row.lunchIn || '', teaOut: row.teaOut || '', teaIn: row.teaIn || '', workMinutes: row.workMinutes ?? null, lunchMinutes: row.lunchMinutes ?? null, teaMinutes: row.teaMinutes ?? null, arrival: row.arrival || '', departure: row.departure || '',
      shortLeave: row.shortLeave || 0, flags: row.flags || [], ruleNote: row.ruleNote || '', chargedTo: row.chargedTo || '',
      wfh: Boolean(row.wfh), inIp: row.inIp || '', inNetwork: row.inNetwork || '', outIp: row.outIp || '', outNetwork: row.outNetwork || '',
      regularised: row.regularised?.at ? { byName: row.regularised.byName, at: row.regularised.at, reason: row.regularised.reason, from: row.regularised.from } : null,
    });
  });
  return out;
};

// One person's month (HR record id). Null when there is no such record.
const monthSummary = async (profileId, month) => {
  if (!R.isMonth(month)) return null;
  const found = await findPerson(profileId);
  if (!found?.profile) return null;
  const settings = await loadSettings();
  const person = buildPerson({ user: found.user, profile: found.profile.toObject ? found.profile.toObject() : found.profile, settings });
  const marks = (await marksFor([String(found.profile._id)], R.monthStart(month), R.monthEnd(month))).get(String(found.profile._id)) || new Map();
  const result = R.monthAttendance({ person: { ...person, weeklyOff: weeklyOffOf(person, settings) }, month, marks, holidays: holidaySet(settings), settings, today: todayOf() });
  return { ...result.counts, counts: result.counts, paid: result.paid, lop: result.lop, days: result.days, unmarked: result.unmarked, lateHalf: result.lateHalf, shortFree: result.shortFree, shortCut: result.shortCut, halfFree: result.halfFree, halfOnLeave: result.halfOnLeave, attPct: result.attPct, punct: result.punct, inService: result.inService };
};
// Attendance % of a month (null when nothing is marked yet).
const attendancePercent = async (profileId, month) => (await monthSummary(profileId, month))?.attPct ?? null;

// Leave used and waiting per HR record and type in a year: Map(profileId -> { [type]: { used, pending } }).
const leaveUse = async (profileIds, year, exceptId = null) => {
  const filter = { status: { $in: ['Approved', 'Pending'] }, kind: { $ne: 'short' }, from: { $gte: `${year}-01-01`, $lte: `${year}-12-31` } };
  if (profileIds) filter.employee = { $in: profileIds };
  if (exceptId) filter._id = { $nin: [].concat(exceptId).filter(Boolean) };
  const leaves = await HrLeave.find(filter).select('employee type days status').lean();
  const out = new Map();
  // Half days the attendance rules took from a leave balance (dayRules: chargedTo) count as half a day used.
  const chargedFilter = { chargedTo: { $nin: ['', null] }, code: 'H', date: { $gte: `${year}-01-01`, $lte: `${year}-12-31` } };
  if (profileIds) chargedFilter.employee = { $in: profileIds };
  const charged = await HrAttendance.find(chargedFilter).select('employee chargedTo').lean();
  charged.forEach((mark) => {
    const key = String(mark.employee);
    const byType = out.get(key) || {};
    const slot = byType[mark.chargedTo] || { used: 0, pending: 0 };
    slot.used += 0.5;
    byType[mark.chargedTo] = slot;
    out.set(key, byType);
  });
  leaves.forEach((leave) => {
    const key = String(leave.employee);
    const byType = out.get(key) || {};
    const slot = byType[leave.type] || { used: 0, pending: 0 };
    if (leave.status === 'Approved') slot.used += leave.days; else slot.pending += leave.days;
    byType[leave.type] = slot;
    out.set(key, byType);
  });
  return out;
};

// One person's balance of each leave type in a year, up to `uptoMonth` (default: this month, or December of a past
// year). A type with 0 days a year keeps no balance (limit: null).
const balancesOf = (person, settings, use, year, uptoMonth) => settings.leaveTypes.map((type) => {
  const slot = use?.[type.code] || { used: 0, pending: 0 };
  const limited = Number(type.daysPerYear) > 0;
  const accrued = limited ? R.accruedLeave({ daysPerYear: type.daysPerYear, joiningDate: person.joiningDate, uptoMonth }) : null;
  return { code: type.code, name: type.name, paid: type.paid !== false, daysPerYear: Number(type.daysPerYear) || 0, accrued, used: slot.used, pending: slot.pending, left: limited ? accrued - slot.used : null };
});
const uptoMonthOf = (year, today) => (String(year) === today.slice(0, 4) ? today.slice(0, 7) : String(year) < today.slice(0, 4) ? `${year}-12` : `${year}-01`);

// Everything payroll needs for a month, worked out now (not the frozen copy).
const computePayroll = async (month, settings, people) => {
  const all = people || await loadPeople(settings);
  const list = peopleBetween(all, R.monthStart(month), R.monthEnd(month));
  const profileIds = list.map((p) => p.profileId).filter(Boolean);
  // Approved salary changes that start after this month (Joining): payroll uses the pay before them.
  let laterChanges = [];
  try {
    const HrIncrement = require('../joining/models/HrIncrement');
    laterChanges = await HrIncrement.find({ employee: { $in: profileIds }, status: 'Approved', effectiveFrom: { $gt: R.monthEnd(month) } }).select('employee fromCtc effectiveFrom').lean();
  } catch { laterChanges = []; }
  const [marks, run, rules, entries, advances] = await Promise.all([
    marksFor(profileIds, R.monthStart(month), R.monthEnd(month)),
    HrPayRun.findOne({ month }).lean(),
    HrIncentiveRule.find({ active: { $ne: false } }).lean(),
    HrIncentiveEntry.find({ month, employee: { $in: profileIds } }).lean(),
    HrAdvance.find({ employee: { $in: profileIds } }).lean(),
  ]);
  const holidays = holidaySet(settings);
  const today = todayOf();
  const adjOf = new Map((run?.adjustments || []).map((a) => [String(a.employee), a]));
  const lines = list.map((person) => {
    const key = person.profileId;
    const attendance = R.monthAttendance({ person: { ...person, weeklyOff: weeklyOffOf(person, settings) }, month, marks: marks.get(key) || new Map(), holidays, settings, today });
    const incentive = R.incentiveFor({ entries: entries.filter((e) => String(e.employee) === key), rules, roleFamily: person.roleFamily });
    const advanceAuto = R.advanceRecovery(advances.filter((a) => String(a.employee) === key), month);
    const adj = adjOf.get(key) || {};
    const pay = R.payInForce(person.pay, laterChanges.filter((c) => String(c.employee) === key));
    const line = R.payLine({ pay, attendance, incentive, advanceAuto, adj, settings });
    return {
      personId: person.id, profileId: key || '', name: person.name, code: person.code, designation: person.designation, department: person.department,
      bank: person.bank, pay: { ctc: pay.ctc || 0, basic: pay.basic || 0, hra: pay.hra || 0, allowance: pay.allowance || 0, monthDays: Number(pay.monthDays) || 0 }, payChangeFrom: pay.changeFrom || '', joiningDate: person.joiningDate,
      attendance: { days: attendance.days, dim: attendance.dim, paid: attendance.paid, lop: attendance.lop, unmarked: attendance.unmarked, counts: attendance.counts, lateHalf: attendance.lateHalf, shortFree: attendance.shortFree, shortCut: attendance.shortCut, halfFree: attendance.halfFree, halfOnLeave: attendance.halfOnLeave },
      note: adj.note || '', ...line,
    };
  });
  return { lines, run, totals: totalsOf(lines) };
};
const totalsOf = (lines) => ['earned', 'incentive', 'bonus', 'pf', 'esi', 'advance', 'penalty', 'tds', 'deductions', 'net'].reduce((sum, key) => ({ ...sum, [key]: lines.reduce((s, l) => s + (Number(l[key]) || 0), 0) }), { people: lines.length });

module.exports = {
  holidaySet, weeklyOffOf, peopleBetween, frozenMonths, isFrozen, FROZEN_MESSAGE, marksFor,
  monthSummary, attendancePercent, leaveUse, balancesOf, uptoMonthOf, computePayroll, totalsOf,
};

// What payroll knows for a person's Full and Final (Exit Management): paid days of the last working month up to the
// last working day, this month's incentive by the rules, and the advance still owed. Null when nothing can be read.
const settlementFigures = async (profileId, lastWorkingDay) => {
  if (!profileId || !/^\d{4}-\d{2}-\d{2}$/.test(String(lastWorkingDay || ''))) return null;
  const month = R.monthOf(lastWorkingDay);
  const found = await findPerson(String(profileId));
  if (!found?.profile) return null;
  const settings = await loadSettings();
  const person = buildPerson({ user: found.user, profile: found.profile.toObject ? found.profile.toObject() : found.profile, settings });
  // Count only up to the last working day, even when the record's exit date is not set yet.
  const marks = (await marksFor([String(found.profile._id)], R.monthStart(month), R.monthEnd(month))).get(String(found.profile._id)) || new Map();
  const att = R.monthAttendance({ person: { ...person, exitDate: lastWorkingDay, weeklyOff: weeklyOffOf(person, settings) }, month, marks, holidays: holidaySet(settings), settings, today: todayOf() });
  const [entries, rules, advances] = await Promise.all([
    HrIncentiveEntry.find({ employee: found.profile._id, month }).lean(),
    HrIncentiveRule.find({}).lean(),
    HrAdvance.find({ employee: found.profile._id, status: 'Active' }).lean(),
  ]);
  return {
    month,
    payDays: att.paid,
    incentive: R.incentiveFor({ entries, rules, roleFamily: person.roleFamily }),
    // Owed now: recoveries of every month already taken off.
    advance: R.rupees(advances.reduce((sum, a) => sum + R.advanceBalance(a, '9999-12'), 0)),
  };
};
module.exports.settlementFigures = settlementFigures;

// Full and Final approved (Exit Management): what it takes off the person's advances is written on them as a recovery
// of the last working month, and an advance paid back in full is closed. Returns [{ advance, amount, month }] so a
// reopened settlement can undo exactly that.
const settleAdvances = async (profileId, amount, lastWorkingDay) => {
  let left = R.rupees(amount);
  if (!profileId || left <= 0) return [];
  const month = R.monthOf(lastWorkingDay || todayOf());
  const advances = await HrAdvance.find({ employee: profileId, status: 'Active' }).sort({ createdAt: 1 });
  const done = [];
  for (const advance of advances) {
    if (left <= 0) break;
    const owed = R.advanceBalance(advance, '9999-12');
    const take = Math.min(owed, left);
    if (take <= 0) continue;
    advance.recoveries.push({ month, amount: take });
    if (owed - take <= 0) advance.status = 'Closed';
    // eslint-disable-next-line no-await-in-loop
    await advance.save();
    done.push({ advance: String(advance._id), amount: take, month });
    left -= take;
  }
  return done;
};
// Undoes settleAdvances (the settlement was reopened).
const unsettleAdvances = async (settled = []) => {
  for (const item of settled) {
    // eslint-disable-next-line no-await-in-loop
    const advance = await HrAdvance.findById(item.advance);
    if (!advance) continue;
    const at = advance.recoveries.findIndex((r) => r.month === item.month && Number(r.amount) === Number(item.amount));
    if (at !== -1) advance.recoveries.splice(at, 1);
    advance.status = 'Active';
    // eslint-disable-next-line no-await-in-loop
    await advance.save();
  }
};
module.exports.settleAdvances = settleAdvances;
module.exports.unsettleAdvances = unsettleAdvances;

// ---- the day rules on a record (dayRules.js) ----
const D = require('./dayRules');
const rulesOf = (settings) => ({
  graceMinutes: settings.graceMinutes, shortLeaveUntilMinutes: settings.shortLeaveUntilMinutes, halfDayUntilMinutes: settings.halfDayUntilMinutes, halfDayLeaveAfterMinutes: settings.halfDayLeaveAfterMinutes, earlyShortLeaveMinutes: settings.earlyShortLeaveMinutes,
  halfDaysFree: settings.halfDaysFree, shortLeaveCutDays: settings.shortLeaveCutDays,
  shortLeavesFree: settings.shortLeavesFree, lunchMinutes: settings.lunchMinutes, teaMinutes: settings.teaMinutes, fullDayHours: settings.fullDayHours, absentBelowHours: settings.absentBelowHours,
});
// Short leaves and half days a person already has earlier this month (the first ones of a month are free; the month's
// pay counts them in date order too: rules.monthAttendance).
const earlierInMonth = (date) => ({ $gte: R.monthStart(R.monthOf(date)), $lt: date });
const shortLeavesUsed = (profileId, date) => HrAttendance.countDocuments({ employee: profileId, code: 'L', date: earlierInMonth(date) });
const halfDaysUsed = (profileId, date) => HrAttendance.countDocuments({ employee: profileId, code: 'H', chargedTo: { $in: ['', null] }, date: earlierInMonth(date) });
// The leave type a half day beyond the free ones is taken from (only when HR Settings says "from the leave balance"):
// the first paid type with half a day left; '' = from the salary.
const halfChargeFor = async (profileId, person, settings, date) => {
  if (settings.halfDayFrom !== 'leave') return '';
  const year = date.slice(0, 4);
  const filter = { employee: profileId, chargedTo: { $nin: ['', null] }, code: 'H', date };
  const own = await HrAttendance.findOne(filter).select('chargedTo').lean();
  const use = (await leaveUse([profileId], year)).get(String(profileId)) || {};
  // This day's own earlier charge is not counted against itself.
  if (own?.chargedTo && use[own.chargedTo]) use[own.chargedTo].used -= 0.5;
  const balances = balancesOf(person, settings, use, year, uptoMonthOf(year, todayOf()));
  return balances.find((b) => b.paid && b.left !== null && b.left - b.pending >= 0.5)?.code || '';
};
// Works the rules out on an attendance record that has a start time (not saved here). HR's own decision
// (regularised) and an approved half-day leave keep their code; the times and hours are still filled.
const applyDayRules = async (doc, { person, settings }) => {
  if (!doc.inTime) { Object.assign(doc, { workMinutes: null, lunchMinutes: null, teaMinutes: null, arrival: '', departure: '', flags: [], ruleNote: '', shortLeave: doc.code === 'L' ? 1 : 0, chargedTo: '' }); return doc; }
  const onHalfLeave = Boolean(doc.leave && doc.half);
  const result = D.evaluateDay({
    inTime: doc.inTime, outTime: doc.outTime, lunchOut: doc.lunchOut, lunchIn: doc.lunchIn, teaOut: doc.teaOut || '', teaIn: doc.teaIn || '',
    shiftStart: person.shiftStart || settings.shiftStart, shiftEnd: person.shiftEnd || settings.shiftEnd,
    rules: rulesOf(settings), shortLeavesUsed: await shortLeavesUsed(doc.employee, doc.date), halfDaysUsed: await halfDaysUsed(doc.employee, doc.date), onHalfLeave,
  });
  Object.assign(doc, { workMinutes: result.workMinutes, lunchMinutes: result.lunchMinutes, teaMinutes: result.teaMinutes, arrival: result.arrival, departure: result.departure, flags: result.flags, ruleNote: result.note });
  if (onHalfLeave) return doc;
  if (doc.regularised?.at) { doc.shortLeave = doc.code === 'L' ? 1 : 0; doc.chargedTo = ''; return doc; }
  doc.code = result.code;
  doc.shortLeave = result.shortLeave;
  doc.chargedTo = result.code === 'H' && result.cut > 0 ? await halfChargeFor(doc.employee, person, settings, doc.date) : '';
  if (doc.chargedTo) doc.ruleNote = `${doc.ruleNote.replace(/: half a day's pay is cut$/, '')}: taken from the ${doc.chargedTo} leave balance, no pay cut`;
  return doc;
};
module.exports.rulesOf = rulesOf;
module.exports.shortLeavesUsed = shortLeavesUsed;
module.exports.halfDaysUsed = halfDaysUsed;
module.exports.applyDayRules = applyDayRules;
