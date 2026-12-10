const mongoose = require('mongoose');
const HrAttendance = require('../models/HrAttendance');
const HrLeave = require('../models/HrLeave');
const StaffLeave = require('../../../../models/StaffLeave');
const { asyncHandler } = require('../../../../middleware/errorHandler');
const { loadSettings, loadPeople, ensureProfile } = require('../../../services/people');
const { logActivity } = require('../../../services/activity');
const input = require('../../../utils/input');
const { today: todayOf, weekdayOf } = require('../../../utils/dates');
const R = require('../rules');
const S = require('../service');

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const brief = (p) => ({ id: p.id, profileId: p.profileId, name: p.name, code: p.code, designation: p.designation, department: p.department, hasLogin: p.hasLogin, shiftStart: p.shiftStart, shiftEnd: p.shiftEnd });

// The register of one day: everyone who should be marked, what is marked, and what is automatic (weekly off, holiday).
const dayRegister = async (date, settings) => {
  const people = S.peopleBetween(await loadPeople(settings), date, date);
  const holidays = S.holidaySet(settings);
  const marks = await S.marksFor(people.map((p) => p.profileId).filter(Boolean), date, date);
  const rows = people.map((p) => {
    const weeklyOff = S.weeklyOffOf(p, settings);
    const auto = R.autoCode(date, { holidays, weeklyOff });
    const mark = p.profileId ? marks.get(p.profileId)?.get(date) || null : null;
    return { ...brief(p), weeklyOff, auto, mark };
  });
  const expected = rows.filter((r) => !r.auto);
  return { rows, counts: { total: rows.length, expected: expected.length, marked: expected.filter((r) => r.mark).length } };
};

// @route GET /api/hr/attendance/day?date=YYYY-MM-DD
const getDay = asyncHandler(async (req, res) => {
  const today = todayOf();
  const date = input.day(req.query.date) || today;
  if (date > today) return fail(res, 400, 'Attendance can be marked up to today only');
  const settings = await loadSettings();
  const [register, frozen] = await Promise.all([dayRegister(date, settings), S.isFrozen(R.monthOf(date))]);
  const holiday = settings.holidays.find((h) => h.date === date) || null;
  res.json({ success: true, date, today, frozen, holiday, officeOff: weekdayOf(date) === settings.weeklyOff, office: { shiftStart: settings.shiftStart, shiftEnd: settings.shiftEnd, graceMinutes: settings.graceMinutes, weeklyOff: settings.weeklyOff }, ...register });
});

// Writes one person's mark for a day (or clears it). Returns { mark } or { error, status }.
const writeMark = async ({ req, profile, date, code, inTime, outTime, note, settings, person }) => {
  const existing = await HrAttendance.findOne({ employee: profile._id, date });
  if (existing?.leave) return { status: 409, error: 'This day is on approved leave. Cancel the leave in Leave requests to change it.' };
  if (!code) {
    if (existing) await existing.deleteOne();
    return { mark: null, cleared: Boolean(existing) };
  }
  const entry = { at: new Date(), byName: req.user.name || '', code, inTime, outTime, note };
  const doc = existing || new HrAttendance({ employee: profile._id, date });
  if (existing) doc.history.push({ at: new Date(), byName: existing.byName, code: existing.code, inTime: existing.inTime, outTime: existing.outTime, note: existing.note });
  Object.assign(doc, { code, half: false, inTime, outTime, note, byName: entry.byName, source: existing?.source === 'self' ? 'self' : 'hr' });
  await doc.save();
  return { mark: { id: String(doc._id), code: doc.code, half: doc.half, inTime: doc.inTime, outTime: doc.outTime, note: doc.note, source: doc.source, byName: doc.byName, leave: '' }, person };
};

// @route PUT /api/hr/attendance/day/:personId   { date, code ('' clears), inTime, outTime, note }
const markDay = asyncHandler(async (req, res) => {
  const today = todayOf();
  const date = input.day(req.body?.date);
  if (!date) return fail(res, 400, 'Choose the date');
  if (date > today) return fail(res, 400, 'Attendance can be marked up to today only');
  if (await S.isFrozen(R.monthOf(date))) return fail(res, 409, S.FROZEN_MESSAGE(R.monthOf(date)));
  const inTime = input.time(req.body?.inTime);
  const outTime = input.time(req.body?.outTime);
  if (inTime === undefined || outTime === undefined) return fail(res, 400, 'Enter times as HH:MM');
  if (inTime && outTime && input.minutesOf(outTime) <= input.minutesOf(inTime)) return fail(res, 400, 'The end time must be after the start time');
  if (outTime && !inTime) return fail(res, 400, 'Enter the start time too');
  let code = String(req.body?.code || '').toUpperCase();
  if (code && !R.MARKABLE.includes(code)) return fail(res, 400, 'Choose a valid status');
  if (['V', 'U'].includes(code)) return fail(res, 400, 'Leave days are marked by approving a leave request (Leave requests tab)');
  const settings = await loadSettings();
  const people = await loadPeople(settings);
  const person = people.find((p) => p.id === req.params.personId || p.profileId === req.params.personId);
  if (!person) return fail(res, 404, 'This person was not found');
  if (!S.peopleBetween([person], date, date).length) return fail(res, 400, `${person.name} was not working on this day`);
  // A start time decides Present or Late (the person's own shift, else the office's, plus the grace minutes).
  if (inTime && (!code || code === 'P' || code === 'L')) code = R.lateCode(inTime, person.shiftStart || settings.shiftStart, settings.graceMinutes);
  if (!code && (inTime || outTime)) return fail(res, 400, 'Choose the status');
  const profile = await ensureProfile(person.id, req);
  const result = await writeMark({ req, profile, date, code, inTime, outTime, note: input.text(req.body?.note, 300), settings, person });
  if (result.error) return fail(res, result.status, result.error);
  logActivity(req, { area: 'attendance', action: code ? 'Attendance marked' : 'Attendance cleared', text: code ? `${person.name}: ${R.CODES.includes(code) ? code : ''} on ${date}${inTime ? ` (in ${inTime}${outTime ? `, out ${outTime}` : ''})` : ''}` : `${person.name}: mark cleared on ${date}`, refType: 'employee', refId: profile._id });
  res.json({ success: true, personId: person.id, profileId: String(profile._id), mark: result.mark });
});

// @route POST /api/hr/attendance/day/mark-present   { date }   Everyone not marked and not off that day -> Present.
const markAllPresent = asyncHandler(async (req, res) => {
  const today = todayOf();
  const date = input.day(req.body?.date) || today;
  if (date > today) return fail(res, 400, 'Attendance can be marked up to today only');
  if (await S.isFrozen(R.monthOf(date))) return fail(res, 409, S.FROZEN_MESSAGE(R.monthOf(date)));
  const settings = await loadSettings();
  const { rows } = await dayRegister(date, settings);
  const todo = rows.filter((r) => !r.auto && !r.mark);
  let marked = 0;
  for (const row of todo) {
    const profile = await ensureProfile(row.id, req);
    if (!profile) continue;
    const done = await HrAttendance.updateOne({ employee: profile._id, date }, { $setOnInsert: { employee: profile._id, date, code: 'P', source: 'hr', byName: req.user.name || '' } }, { upsert: true });
    if (done.upsertedCount) marked += 1;
  }
  if (marked) logActivity(req, { area: 'attendance', action: 'Marked present', text: `${marked} people marked present on ${date}` });
  res.json({ success: true, marked });
});

// @route GET /api/hr/attendance/month?month=YYYY-MM   The monthly register: a code per person per day + totals.
const getMonth = asyncHandler(async (req, res) => {
  const today = todayOf();
  const month = R.isMonth(req.query.month) ? req.query.month : today.slice(0, 7);
  const settings = await loadSettings();
  const people = S.peopleBetween(await loadPeople(settings), R.monthStart(month), R.monthEnd(month));
  const [marks, frozen] = await Promise.all([S.marksFor(people.map((p) => p.profileId).filter(Boolean), R.monthStart(month), R.monthEnd(month)), S.isFrozen(month)]);
  const holidays = S.holidaySet(settings);
  const days = R.monthDays(month);
  const rows = people.map((p) => {
    const weeklyOff = S.weeklyOffOf(p, settings);
    const own = (p.profileId && marks.get(p.profileId)) || new Map();
    const window = R.eligibleWindow(p, month);
    const cells = days.map((day) => {
      if (!window || day < window.from || day > window.to) return { day, out: true };
      const mark = own.get(day);
      return { day, code: mark?.code || R.autoCode(day, { holidays, weeklyOff }) || '', auto: !mark, half: Boolean(mark?.half), leave: Boolean(mark?.leave), inTime: mark?.inTime || '', outTime: mark?.outTime || '' };
    });
    const summary = R.monthAttendance({ person: { ...p, weeklyOff }, month, marks: own, holidays, settings, today });
    return { ...brief(p), cells, summary: { counts: summary.counts, paid: summary.paid, lop: summary.lop, unmarked: summary.unmarked, lateHalf: summary.lateHalf, attPct: summary.attPct } };
  });
  res.json({ success: true, month, label: R.monthLabel(month), today, frozen, days, holidays: settings.holidays.filter((h) => h.date.startsWith(month)), rows });
});

// ---------- Leave ----------
const formatLeave = (leave) => ({
  id: String(leave._id), profileId: String(leave.employee), employeeName: leave.employeeName, type: leave.type, typeName: leave.typeName, paid: leave.paid,
  from: leave.from, to: leave.to, halfDay: leave.halfDay, days: leave.days, reason: leave.reason, status: leave.status,
  requestedByName: leave.requestedByName, approverRole: leave.approverRole, decidedByName: leave.decidedByName, decidedAt: leave.decidedAt,
  decisionNote: leave.decisionNote, cancelledByName: leave.cancelledByName, onCareSchedule: Boolean(leave.staffLeave), createdAt: leave.createdAt,
});

// @route GET /api/hr/attendance/leaves?status=&year=
const listLeaves = asyncHandler(async (req, res) => {
  const filter = {};
  if (['Pending', 'Approved', 'Rejected', 'Cancelled'].includes(req.query.status)) filter.status = req.query.status;
  if (/^\d{4}$/.test(String(req.query.year || ''))) filter.from = { $gte: `${req.query.year}-01-01`, $lte: `${req.query.year}-12-31` };
  const leaves = await HrLeave.find(filter).sort({ from: -1 }).limit(500).lean();
  const order = { Pending: 0, Approved: 1, Rejected: 2, Cancelled: 3 };
  res.json({ success: true, leaves: leaves.map(formatLeave).sort((a, b) => order[a.status] - order[b.status] || b.from.localeCompare(a.from)) });
});

// The days of a leave for a person (offs and holidays left out).
const leaveSpan = (person, settings, from, to, halfDay) => {
  const holidays = S.holidaySet(settings);
  const weeklyOff = S.weeklyOffOf(person, settings);
  return R.leaveDays({ from, to, halfDay, isOff: (day) => Boolean(R.autoCode(day, { holidays, weeklyOff })) });
};

// @route POST /api/hr/attendance/leaves   { person, type, from, to, halfDay, reason }
const createLeave = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const from = input.day(body.from);
  const to = input.day(body.to || body.from);
  const halfDay = body.halfDay === true || body.halfDay === 'true';
  if (!body.person) return fail(res, 400, 'Choose the person');
  if (!from || !to) return fail(res, 400, 'Choose the leave dates');
  if (to < from) return fail(res, 400, 'The leave cannot end before it starts');
  if (from.slice(0, 4) !== to.slice(0, 4)) return fail(res, 400, 'A leave cannot cross the year end. Make two requests: up to 31 December, and from 1 January.');
  if (halfDay && from !== to) return fail(res, 400, 'A half-day leave is for one day: keep the same start and end date');
  const settings = await loadSettings();
  const type = settings.leaveTypes.find((t) => t.code === body.type);
  if (!type) return fail(res, 400, 'Choose the leave type');
  const people = await loadPeople(settings);
  const person = people.find((p) => p.id === body.person || p.profileId === body.person);
  if (!person || person.excluded) return fail(res, 404, 'This person was not found');
  if (!S.peopleBetween([person], from, to).length) return fail(res, 400, `${person.name} is not working on these days`);
  const span = leaveSpan(person, settings, from, to, halfDay);
  if (!span.count) return fail(res, 400, 'These days are all weekly offs or holidays: there is nothing to take leave for');
  const profile = await ensureProfile(person.id, req);
  const clash = await HrLeave.findOne({ employee: profile._id, status: { $in: ['Pending', 'Approved'] }, from: { $lte: to }, to: { $gte: from } }).lean();
  if (clash) return fail(res, 409, `${person.name} already has a ${clash.status.toLowerCase()} leave from ${clash.from} to ${clash.to}`);
  const leave = await HrLeave.create({
    employee: profile._id, employeeName: person.name, type: type.code, typeName: type.name, paid: type.paid !== false,
    from, to, halfDay, days: span.count, reason: input.text(body.reason, 500), requestedByName: req.user.name || '',
  });
  logActivity(req, { area: 'attendance', action: 'Leave requested', text: `${person.name}: ${type.code} ${from}${to !== from ? ` to ${to}` : ''} (${span.count} day${span.count === 1 ? '' : 's'})`, refType: 'leave', refId: leave._id });
  res.status(201).json({ success: true, leave: formatLeave(leave) });
});

const findLeave = async (id) => (mongoose.isValidObjectId(id) ? HrLeave.findById(id) : null);

// @route POST /api/hr/attendance/leaves/:id/approve   { note }
const approveLeave = asyncHandler(async (req, res) => {
  const leave = await findLeave(req.params.id);
  if (!leave) return fail(res, 404, 'This leave request was not found');
  if (leave.status !== 'Pending') return fail(res, 409, `This leave is already ${leave.status.toLowerCase()}`);
  const settings = await loadSettings();
  const people = await loadPeople(settings);
  const person = people.find((p) => p.profileId === String(leave.employee));
  if (!person) return fail(res, 404, 'The person of this leave was not found');
  const frozen = await S.frozenMonths([R.monthOf(leave.from), R.monthOf(leave.to)]);
  if (frozen.size) return fail(res, 409, S.FROZEN_MESSAGE([...frozen][0]));
  const span = leaveSpan(person, settings, leave.from, leave.to, leave.halfDay);
  if (!span.count) return fail(res, 400, 'These days are all weekly offs or holidays now. Reject this request.');
  // The balance: leave earned up to the leave's month, less what is already approved this year.
  const type = settings.leaveTypes.find((t) => t.code === leave.type);
  if (type && Number(type.daysPerYear) > 0) {
    const year = leave.from.slice(0, 4);
    const use = (await S.leaveUse([leave.employee], year, leave._id)).get(String(leave.employee)) || {};
    const accrued = R.accruedLeave({ daysPerYear: type.daysPerYear, joiningDate: person.joiningDate, uptoMonth: R.monthOf(leave.to) });
    const left = accrued - (use[leave.type]?.used || 0);
    if (span.count > left) return fail(res, 409, `${person.name} has ${Math.max(left, 0)} day${left === 1 ? '' : 's'} of ${type.name} left by ${R.monthLabel(R.monthOf(leave.to))} (${type.daysPerYear} a year, earned month by month). Approve fewer days, or ask for Leave without pay.`);
  }
  // Leave days take over any mark of those days (the old mark is kept in the day's history).
  const code = leave.paid ? 'V' : 'U';
  const existingDays = await HrAttendance.find({ employee: leave.employee, date: { $in: span.days } });
  const taken = existingDays.find((d) => d.leave && String(d.leave) !== String(leave._id));
  if (taken) return fail(res, 409, `${taken.date} is already on another leave`);
  for (const day of span.days) {
    const existing = existingDays.find((d) => d.date === day);
    const doc = existing || new HrAttendance({ employee: leave.employee, date: day });
    if (existing) doc.history.push({ at: new Date(), byName: existing.byName, code: existing.code, inTime: existing.inTime, outTime: existing.outTime, note: existing.note });
    Object.assign(doc, { code, half: leave.halfDay, source: 'leave', leave: leave._id, byName: req.user.name || '', note: `${leave.type} leave` });
    await doc.save();
  }
  // Someone with a login: the leave goes on the Care Schedule too (the PCC's follow-ups that day show it).
  if (person.hasLogin && person.userId) {
    const staffLeave = await StaffLeave.create({ user: person.userId, userName: person.name, from: span.days[0], to: span.days[span.days.length - 1], reason: `${leave.typeName || leave.type}${leave.halfDay ? ' (half day)' : ''}${leave.reason ? `: ${leave.reason}` : ''}`.slice(0, 300), createdBy: req.user._id, createdByName: req.user.name || '' });
    leave.staffLeave = staffLeave._id;
  }
  Object.assign(leave, { status: 'Approved', days: span.count, decidedByName: req.user.name || '', decidedAt: new Date(), decisionNote: input.text(req.body?.note, 300) });
  await leave.save();
  logActivity(req, { area: 'attendance', action: 'Leave approved', text: `${leave.employeeName}: ${leave.type} ${leave.from}${leave.to !== leave.from ? ` to ${leave.to}` : ''}`, refType: 'leave', refId: leave._id });
  res.json({ success: true, leave: formatLeave(leave) });
});

// @route POST /api/hr/attendance/leaves/:id/reject   { note }
const rejectLeave = asyncHandler(async (req, res) => {
  const leave = await findLeave(req.params.id);
  if (!leave) return fail(res, 404, 'This leave request was not found');
  if (leave.status !== 'Pending') return fail(res, 409, `This leave is already ${leave.status.toLowerCase()}`);
  Object.assign(leave, { status: 'Rejected', decidedByName: req.user.name || '', decidedAt: new Date(), decisionNote: input.text(req.body?.note, 300) });
  await leave.save();
  logActivity(req, { area: 'attendance', action: 'Leave rejected', text: `${leave.employeeName}: ${leave.type} ${leave.from}`, refType: 'leave', refId: leave._id });
  res.json({ success: true, leave: formatLeave(leave) });
});

// @route POST /api/hr/attendance/leaves/:id/cancel   A request, or an approved leave (its days and its Care Schedule entry are cleared).
const cancelLeave = asyncHandler(async (req, res) => {
  const leave = await findLeave(req.params.id);
  if (!leave) return fail(res, 404, 'This leave request was not found');
  if (!['Pending', 'Approved'].includes(leave.status)) return fail(res, 409, `This leave is already ${leave.status.toLowerCase()}`);
  if (leave.status === 'Approved') {
    const frozen = await S.frozenMonths([R.monthOf(leave.from), R.monthOf(leave.to)]);
    if (frozen.size) return fail(res, 409, S.FROZEN_MESSAGE([...frozen][0]));
    await HrAttendance.deleteMany({ leave: leave._id });
    if (leave.staffLeave) await StaffLeave.updateOne({ _id: leave.staffLeave, removedAt: null }, { $set: { removedAt: new Date(), removedByName: req.user.name || '' } });
  }
  Object.assign(leave, { status: 'Cancelled', cancelledByName: req.user.name || '' });
  await leave.save();
  logActivity(req, { area: 'attendance', action: 'Leave cancelled', text: `${leave.employeeName}: ${leave.type} ${leave.from}`, refType: 'leave', refId: leave._id });
  res.json({ success: true, leave: formatLeave(leave) });
});

// @route GET /api/hr/attendance/balances?year=YYYY   Every working person's balance of each leave type.
const getBalances = asyncHandler(async (req, res) => {
  const today = todayOf();
  const year = /^\d{4}$/.test(String(req.query.year || '')) ? String(req.query.year) : today.slice(0, 4);
  const settings = await loadSettings();
  const people = S.peopleBetween(await loadPeople(settings), `${year}-01-01`, `${year}-12-31`);
  const use = await S.leaveUse(null, year);
  const uptoMonth = S.uptoMonthOf(year, today);
  res.json({
    success: true, year, uptoMonth, types: settings.leaveTypes,
    rows: people.map((p) => ({ ...brief(p), joiningDate: p.joiningDate, balances: S.balancesOf(p, settings, p.profileId ? use.get(p.profileId) : null, year, uptoMonth) })),
  });
});

module.exports = { getDay, markDay, markAllPresent, getMonth, listLeaves, createLeave, approveLeave, rejectLeave, cancelLeave, getBalances, formatLeave };
