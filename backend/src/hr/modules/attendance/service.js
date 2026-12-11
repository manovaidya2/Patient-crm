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
  rows.forEach((row) => {
    const key = String(row.employee);
    if (!out.has(key)) out.set(key, new Map());
    out.get(key).set(row.date, { id: idOf(row), code: row.code, half: row.half, inTime: row.inTime, outTime: row.outTime, source: row.source, note: row.note, byName: row.byName, leave: idOf(row.leave), updatedAt: row.updatedAt });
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
  return { ...result.counts, counts: result.counts, paid: result.paid, lop: result.lop, days: result.days, unmarked: result.unmarked, lateHalf: result.lateHalf, attPct: result.attPct, punct: result.punct, inService: result.inService };
};
// Attendance % of a month (null when nothing is marked yet).
const attendancePercent = async (profileId, month) => (await monthSummary(profileId, month))?.attPct ?? null;

// Leave used and waiting per HR record and type in a year: Map(profileId -> { [type]: { used, pending } }).
const leaveUse = async (profileIds, year, exceptId = null) => {
  const filter = { status: { $in: ['Approved', 'Pending'] }, from: { $gte: `${year}-01-01`, $lte: `${year}-12-31` } };
  if (profileIds) filter.employee = { $in: profileIds };
  if (exceptId) filter._id = { $ne: exceptId };
  const leaves = await HrLeave.find(filter).select('employee type days status').lean();
  const out = new Map();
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
      bank: person.bank, pay: { ctc: pay.ctc || 0, basic: pay.basic || 0, hra: pay.hra || 0, allowance: pay.allowance || 0 }, payChangeFrom: pay.changeFrom || '', joiningDate: person.joiningDate,
      attendance: { days: attendance.days, dim: attendance.dim, paid: attendance.paid, lop: attendance.lop, unmarked: attendance.unmarked, counts: attendance.counts, lateHalf: attendance.lateHalf },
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
