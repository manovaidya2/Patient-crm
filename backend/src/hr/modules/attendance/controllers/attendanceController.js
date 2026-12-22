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
const B = require('../leaveBlock');
const HrEmployee = require('../../../models/HrEmployee');
const { sendHrFile } = require('../../../utils/upload');
const HrWfh = require('../models/HrWfh');

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const brief = (p) => ({ id: p.id, profileId: p.profileId, name: p.name, code: p.code, designation: p.designation, department: p.department, hasLogin: p.hasLogin, shiftStart: p.shiftStart, shiftEnd: p.shiftEnd });

// The register of one day: everyone who should be marked, what is marked, and what is automatic (weekly off, holiday).
const dayRegister = async (date, settings) => {
  const people = S.peopleBetween(await loadPeople(settings), date, date);
  const holidays = S.holidaySet(settings);
  const year = date.slice(0, 4);
  const [marks, use, wfhRows] = await Promise.all([S.marksFor(people.map((p) => p.profileId).filter(Boolean), date, date), S.leaveUse(null, year), HrWfh.find({ date }).select('employee').lean()]);
  const wfh = new Set(wfhRows.map((w) => String(w.employee)));
  const rows = people.map((p) => {
    const weeklyOff = S.weeklyOffOf(p, settings);
    const auto = R.autoCode(date, { holidays, weeklyOff });
    const mark = p.profileId ? marks.get(p.profileId)?.get(date) || null : null;
    // What is left of each leave type by this day's month (null = a type with no yearly limit).
    const leaveLeft = Object.fromEntries(S.balancesOf(p, settings, p.profileId ? use.get(p.profileId) : null, year, R.monthOf(date)).map((b) => [b.code, b.left]));
    return { ...brief(p), weeklyOff, auto, mark, leaveLeft, wfh: Boolean(p.profileId && wfh.has(p.profileId)) };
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
  res.json({ success: true, date, today, frozen, holiday, unmarkedDay: settings.unmarkedDay, networks: { on: Boolean(settings.officeNetworkOnly), saved: settings.officeNetworks.length }, officeOff: weekdayOf(date) === settings.weeklyOff, office: { shiftStart: settings.shiftStart, shiftEnd: settings.shiftEnd, graceMinutes: settings.graceMinutes, weeklyOff: settings.weeklyOff }, leaveTypes: settings.leaveTypes, rules: S.rulesOf(settings), ...register });
});

const longLeaveMessage = (leave) => `This day is part of a leave from ${leave.from} to ${leave.to}. Cancel that leave in Leave requests to change its days.`;

// Takes an approved leave back: off the Care Schedule, and its days are cleared (or, with keepMarks, only freed
// so the caller can write the new mark on them). A waiting request is simply cancelled.
const releaseLeave = async (req, leave, { keepMarks = false } = {}) => {
  if (leave.status === 'Approved') {
    if (keepMarks) await HrAttendance.updateMany({ leave: leave._id }, { $set: { leave: null, half: false } });
    else await HrAttendance.deleteMany({ leave: leave._id });
    if (leave.staffLeave) await StaffLeave.updateOne({ _id: leave.staffLeave, removedAt: null }, { $set: { removedAt: new Date(), removedByName: req.user.name || '' } });
  }
  Object.assign(leave, { status: 'Cancelled', cancelledByName: req.user.name || '' });
  await leave.save();
};

// Approves a leave: checks the balance, marks its days (V paid / U unpaid; the old mark stays in the day's history)
// and puts it on the Care Schedule. One path for a leave request and for a leave marked in the register, so the
// balance, the payroll and the Care Schedule always agree. `replacing`: the one-day leave this one takes the place
// of. `times`: the hours worked on a half-day leave. Returns { error, status } or { span }.
const grantLeave = async (req, leave, { person, settings, replacing = null, times = null, note = '' }) => {
  const span = leaveSpan(person, settings, leave.from, leave.to, leave.halfDay);
  if (!span.count) return { status: 400, error: 'These days are all weekly offs or holidays: there is nothing to take leave for' };
  // The balance: leave earned up to the leave's month, less what is already approved this year.
  const type = settings.leaveTypes.find((t) => t.code === leave.type);
  if (type && Number(type.daysPerYear) > 0) {
    const year = leave.from.slice(0, 4);
    const use = (await S.leaveUse([leave.employee], year, [leave._id, replacing?._id])).get(String(leave.employee)) || {};
    const accrued = R.accruedLeave({ daysPerYear: type.daysPerYear, joiningDate: person.joiningDate, uptoMonth: R.monthOf(leave.to) });
    const left = accrued - (use[leave.type]?.used || 0);
    if (span.count > left) {
      const unpaid = settings.leaveTypes.find((t) => t.paid === false);
      return { status: 409, error: `${person.name} has ${Math.max(left, 0)} day${left === 1 ? '' : 's'} of ${type.name} left by ${R.monthLabel(R.monthOf(leave.to))} (${type.daysPerYear} a year, earned month by month). Give fewer days, another leave type${unpaid ? `, or ${unpaid.name}` : ''}.` };
    }
  }
  const code = leave.paid ? 'V' : 'U';
  const existingDays = await HrAttendance.find({ employee: leave.employee, date: { $in: span.days } });
  const taken = existingDays.find((d) => d.leave && ![String(leave._id), String(replacing?._id || '')].includes(String(d.leave)));
  if (taken) return { status: 409, error: `${taken.date} is already on another leave` };
  if (replacing) await releaseLeave(req, replacing, { keepMarks: true });
  for (const day of span.days) {
    const existing = existingDays.find((d) => d.date === day);
    const doc = existing || new HrAttendance({ employee: leave.employee, date: day });
    if (existing) doc.history.push({ at: new Date(), byName: existing.byName, code: existing.code, inTime: existing.inTime, outTime: existing.outTime, note: existing.note });
    Object.assign(doc, { code, half: leave.halfDay, source: 'leave', leave: leave._id, byName: req.user.name || '', note: `${leave.type} leave`, shortLeave: 0, chargedTo: '', regularised: { byName: '', at: null, reason: '', from: '' } });
    // A half-day leave: the other half is worked, so its times stay and the hours are worked out (the code stays).
    if (leave.halfDay && times?.inTime) Object.assign(doc, { inTime: times.inTime, outTime: times.outTime || '', lunchOut: times.lunchOut || '', lunchIn: times.lunchIn || '', teaOut: times.teaOut || '', teaIn: times.teaIn || '' });
    if (leave.halfDay && doc.inTime) await S.applyDayRules(doc, { person, settings });
    await doc.save();
  }
  // Someone with a login: the leave goes on the Care Schedule too (the PCC's follow-ups that day show it).
  if (person.hasLogin && person.userId) {
    const staffLeave = await StaffLeave.create({ user: person.userId, userName: person.name, from: span.days[0], to: span.days[span.days.length - 1], reason: `${leave.typeName || leave.type}${leave.halfDay ? ' (half day)' : ''}${leave.reason ? `: ${leave.reason}` : ''}`.slice(0, 300), createdBy: req.user._id, createdByName: req.user.name || '' });
    leave.staffLeave = staffLeave._id;
  }
  Object.assign(leave, { status: 'Approved', days: span.count, decidedByName: req.user.name || '', decidedAt: new Date(), decisionNote: note });
  await leave.save();
  return { span };
};

const REGISTER_NOTE = 'Marked in the attendance register';
// A leave marked straight in the register (PUT /day/:personId with leaveType): an approved one-day leave is made, so
// it counts in the balance, shows in Leave requests and reaches the payroll like any other leave.
const markLeaveDay = async (req, res, { profile, person, settings, date, leaveType, times, half = false }) => {
  const type = settings.leaveTypes.find((t) => t.code === leaveType);
  if (!type) return fail(res, 400, 'Choose the leave type');
  const halfDay = half || req.body?.halfDay === true || req.body?.halfDay === 'true';
  const auto = R.autoCode(date, { holidays: S.holidaySet(settings), weeklyOff: S.weeklyOffOf(person, settings) });
  if (auto) return fail(res, 400, `This day is ${auto === 'W' ? `${person.name}'s weekly off` : 'a holiday'}: no leave is needed`);
  const existing = await HrAttendance.findOne({ employee: profile._id, date }).select('leave').lean();
  const replacing = existing?.leave ? await HrLeave.findById(existing.leave) : null;
  if (replacing && replacing.from !== replacing.to) return fail(res, 409, longLeaveMessage(replacing));
  const markOf = async () => (await S.marksFor([String(profile._id)], date, date)).get(String(profile._id))?.get(date) || null;
  // The same leave again: nothing new is made; on a half day the hours worked are saved.
  if (replacing && replacing.status === 'Approved' && replacing.type === type.code && Boolean(replacing.halfDay) === halfDay) {
    const doc = halfDay ? await HrAttendance.findOne({ employee: profile._id, date }) : null;
    if (doc && ['inTime', 'outTime', 'lunchOut', 'lunchIn', 'teaOut', 'teaIn'].some((key) => (doc[key] || '') !== (times[key] || ''))) {
      doc.history.push({ at: new Date(), byName: doc.byName, code: doc.code, inTime: doc.inTime, outTime: doc.outTime, note: doc.note });
      Object.assign(doc, { inTime: times.inTime || '', outTime: times.outTime || '', lunchOut: times.lunchOut || '', lunchIn: times.lunchIn || '', teaOut: times.teaOut || '', teaIn: times.teaIn || '', byName: req.user.name || '' });
      await S.applyDayRules(doc, { person, settings });
      await doc.save();
    }
    return res.json({ success: true, personId: person.id, profileId: String(profile._id), mark: await markOf(), leave: formatLeave(replacing) });
  }
  const clash = await HrLeave.findOne({ employee: profile._id, status: { $in: ['Pending', 'Approved'] }, from: { $lte: date }, to: { $gte: date }, ...(replacing ? { _id: { $ne: replacing._id } } : {}) }).lean();
  if (clash) return fail(res, 409, clash.status === 'Pending' ? `${person.name} has a leave request waiting for ${clash.from}${clash.to !== clash.from ? ` to ${clash.to}` : ''}. Approve or reject it in Leave requests.` : longLeaveMessage(clash));
  const leave = new HrLeave({
    employee: profile._id, employeeName: person.name, type: type.code, typeName: type.name, paid: type.paid !== false,
    from: date, to: date, halfDay, days: halfDay ? 0.5 : 1, reason: input.text(req.body?.note, 500) || REGISTER_NOTE, requestedByName: req.user.name || '',
  });
  const granted = await grantLeave(req, leave, { person, settings, replacing, times: halfDay ? times : null, note: REGISTER_NOTE });
  if (granted.error) return fail(res, granted.status, granted.error);
  logActivity(req, { area: 'attendance', action: 'Leave marked', text: `${person.name}: ${type.name}${halfDay ? ' (half day)' : ''} on ${date}`, refType: 'leave', refId: leave._id });
  return res.json({ success: true, personId: person.id, profileId: String(profile._id), mark: await markOf(), leave: formatLeave(leave) });
};

// Writes one person's mark for a day (or clears it). Returns { mark } or { error, status }.
const writeMark = async ({ req, profile, date, code, inTime, outTime, note, settings, person, lunchOut = '', lunchIn = '', teaOut = '', teaIn = '', regularise = '' }) => {
  const existing = await HrAttendance.findOne({ employee: profile._id, date });
  if (existing?.leave) {
    const leave = await HrLeave.findById(existing.leave);
    if (leave && leave.from !== leave.to) return { status: 409, error: longLeaveMessage(leave) };
    // A one-day leave gives way to the new mark: the leave is cancelled, the day's history keeps it.
    if (leave) await releaseLeave(req, leave, { keepMarks: Boolean(code) });
    if (code) Object.assign(existing, { leave: null, half: false });
    else { if (!leave) await existing.deleteOne(); return { mark: null, cleared: true }; }
  }
  if (!code) {
    if (existing) await existing.deleteOne();
    return { mark: null, cleared: Boolean(existing) };
  }
  const entry = { at: new Date(), byName: req.user.name || '', code, inTime, outTime, note };
  const doc = existing || new HrAttendance({ employee: profile._id, date });
  if (existing) doc.history.push({ at: new Date(), byName: existing.byName, code: existing.code, inTime: existing.inTime, outTime: existing.outTime, note: `${existing.note || ''}${existing.lunchOut ? ` lunch ${existing.lunchOut}-${existing.lunchIn || ''}` : ''}${existing.teaOut ? ` tea ${existing.teaOut}-${existing.teaIn || ''}` : ''}`.trim() });
  const was = existing?.code || '';
  Object.assign(doc, { code: code || 'P', half: false, inTime, outTime, lunchOut, lunchIn, teaOut, teaIn, note, byName: entry.byName, source: existing?.source === 'self' ? 'self' : 'hr' });
  // HR decides the day by hand, against the rules, with the reason (regularise); else the rules decide from the times.
  doc.regularised = regularise ? { byName: entry.byName, at: new Date(), reason: regularise, from: was } : { byName: '', at: null, reason: '', from: '' };
  await S.applyDayRules(doc, { person, settings });
  await doc.save();
  const saved = (await S.marksFor([String(profile._id)], date, date)).get(String(profile._id))?.get(date);
  return { mark: saved, person };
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
  const lunchOut = input.time(req.body?.lunchOut);
  const lunchIn = input.time(req.body?.lunchIn);
  if (lunchOut === undefined || lunchIn === undefined) return fail(res, 400, 'Enter lunch times as HH:MM');
  if (lunchOut && !inTime) return fail(res, 400, 'Enter the start time before the lunch');
  if (lunchIn && !lunchOut) return fail(res, 400, 'Enter when the lunch started too');
  if (lunchOut && input.minutesOf(lunchOut) <= input.minutesOf(inTime)) return fail(res, 400, 'Lunch starts after the day starts');
  if (lunchOut && lunchIn && input.minutesOf(lunchIn) <= input.minutesOf(lunchOut)) return fail(res, 400, 'Lunch ends after it starts');
  if (outTime && (lunchIn || lunchOut) && input.minutesOf(outTime) < input.minutesOf(lunchIn || lunchOut)) return fail(res, 400, 'The day ends after the lunch');
  // The tea break (one a day): after the start and, when there is a lunch, after the lunch is over.
  const teaOut = input.time(req.body?.teaOut);
  const teaIn = input.time(req.body?.teaIn);
  if (teaOut === undefined || teaIn === undefined) return fail(res, 400, 'Enter tea break times as HH:MM');
  if (teaOut && !inTime) return fail(res, 400, 'Enter the start time before the tea break');
  if (teaIn && !teaOut) return fail(res, 400, 'Enter when the tea break started too');
  if (teaOut && input.minutesOf(teaOut) <= input.minutesOf(inTime)) return fail(res, 400, 'The tea break starts after the day starts');
  if (teaOut && lunchOut && !lunchIn) return fail(res, 400, 'Enter when the lunch ended before the tea break');
  if (teaOut && lunchIn && input.minutesOf(teaOut) < input.minutesOf(lunchIn)) return fail(res, 400, 'The tea break comes after the lunch');
  if (teaOut && teaIn && input.minutesOf(teaIn) <= input.minutesOf(teaOut)) return fail(res, 400, 'The tea break ends after it starts');
  if (outTime && (teaIn || teaOut) && input.minutesOf(outTime) < input.minutesOf(teaIn || teaOut)) return fail(res, 400, 'The day ends after the tea break');
  // Regularise: HR sets the status by hand for a day that has times (a real reason: client visit, system down ...).
  const regularise = input.text(req.body?.regularise, 300);
  let code = String(req.body?.code || '').toUpperCase();
  if (code && !R.MARKABLE.includes(code)) return fail(res, 400, 'Choose a valid status');
  const leaveType = String(req.body?.leaveType || '').trim();
  const settings = await loadSettings();
  const people = await loadPeople(settings);
  const person = people.find((p) => p.id === req.params.personId || p.profileId === req.params.personId);
  if (!person) return fail(res, 404, 'This person was not found');
  if (!S.peopleBetween([person], date, date).length) return fail(res, 400, `${person.name} was not working on this day`);
  // With a start time the attendance rules decide the status (HR Settings), unless HR regularises the day.
  if (regularise && !code) return fail(res, 400, 'Choose the status you are setting');
  if (regularise && !inTime) return fail(res, 400, 'A day without times is simply marked: no reason is needed');
  const profile = await ensureProfile(person.id, req);
  const times = { inTime, outTime, lunchOut, lunchIn, teaOut, teaIn };
  if (leaveType) return markLeaveDay(req, res, { profile, person, settings, date, leaveType, times });
  // Times typed on a half-day leave (the half that was worked) keep the leave.
  const dropLeave = req.body?.dropLeave === true;
  const halfLeave = dropLeave ? null : await HrAttendance.findOne({ employee: profile._id, date, half: true, leave: { $ne: null } }).select('leave code').lean();
  if (halfLeave && (code === halfLeave.code || (!code && inTime))) {
    const own = await HrLeave.findById(halfLeave.leave).select('type').lean();
    if (own) return markLeaveDay(req, res, { profile, person, settings, date, leaveType: own.type, times, half: true });
  }
  if (['V', 'U'].includes(code)) return fail(res, 400, 'Choose which leave it is (casual, sick, without pay ...)');
  const result = await writeMark({ req, profile, date, code: code || (inTime ? 'P' : ''), inTime, outTime, lunchOut, lunchIn, teaOut, teaIn, regularise: inTime ? regularise : '', note: input.text(req.body?.note, 300), settings, person });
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
    if (done.upsertedCount) { marked += 1; require('../changeLog').recordAllPresent(req, { profile, person: row, date }); }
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
      const autoCode = R.autoCode(day, { holidays, weeklyOff }) || (R.absentFromDay(settings) && day >= R.absentFromDay(settings) && day < today ? 'A' : '');
      return { day, code: mark?.code || autoCode, auto: !mark, half: Boolean(mark?.half), leave: Boolean(mark?.leave), leaveType: mark?.leaveType || '', leaveName: mark?.leaveName || '', leaveLong: Boolean(mark?.leave && mark.leaveFrom !== mark.leaveTo), regularised: mark?.regularised?.reason || '', flags: mark?.flags || [], shortLeave: mark?.shortLeave || 0, ruleNote: mark?.ruleNote || '', workMinutes: mark?.workMinutes ?? null, inTime: mark?.inTime || '', outTime: mark?.outTime || '', lunchOut: mark?.lunchOut || '', lunchIn: mark?.lunchIn || '', teaOut: mark?.teaOut || '', teaIn: mark?.teaIn || '' };
    });
    const summary = R.monthAttendance({ person: { ...p, weeklyOff }, month, marks: own, holidays, settings, today });
    return { ...brief(p), cells, summary: { counts: summary.counts, paid: summary.paid, lop: summary.lop, unmarked: summary.unmarked, lateHalf: summary.lateHalf, attPct: summary.attPct } };
  });
  res.json({ success: true, month, label: R.monthLabel(month), today, frozen, days, leaveTypes: settings.leaveTypes, holidays: settings.holidays.filter((h) => h.date.startsWith(month)), rows });
});

// @route GET /api/hr/attendance/hours?month=YYYY-MM   The hours report: what the day clock recorded for each person
// (days worked, hours, short leaves, half days, long lunches and tea breaks, days under the full-day hours, days
// without an End) and every day's times.
const getHours = asyncHandler(async (req, res) => {
  const today = todayOf();
  const month = R.isMonth(req.query.month) ? req.query.month : today.slice(0, 7);
  const settings = await loadSettings();
  const people = S.peopleBetween(await loadPeople(settings), R.monthStart(month), R.monthEnd(month));
  const marks = await S.marksFor(people.map((p) => p.profileId).filter(Boolean), R.monthStart(month), R.monthEnd(month));
  const clockOf = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  const mean = (list) => (list.length ? Math.round(list.reduce((sum, n) => sum + n, 0) / list.length) : null);
  const rows = people.map((p) => {
    const own = [...((p.profileId && marks.get(p.profileId)) || new Map()).entries()].map(([day, m]) => ({ day, ...m })).sort((a, b) => a.day.localeCompare(b.day));
    const timed = own.filter((m) => m.inTime);
    const ended = timed.filter((m) => m.workMinutes !== null);
    const lunches = timed.filter((m) => m.lunchMinutes !== null).map((m) => m.lunchMinutes);
    const teas = timed.filter((m) => m.teaMinutes !== null).map((m) => m.teaMinutes);
    const avgIn = mean(timed.map((m) => input.minutesOf(m.inTime)));
    const avgOut = mean(timed.filter((m) => m.outTime).map((m) => input.minutesOf(m.outTime)));
    return {
      ...brief(p), daysWorked: timed.length, totalMinutes: ended.reduce((sum, m) => sum + m.workMinutes, 0), avgMinutes: mean(ended.map((m) => m.workMinutes)),
      avgIn: avgIn === null ? '' : clockOf(avgIn), avgOut: avgOut === null ? '' : clockOf(avgOut), avgLunch: mean(lunches), avgTea: mean(teas),
      shortLeaves: own.filter((m) => m.code === 'L').length, halfDays: own.filter((m) => m.code === 'H').length, absents: own.filter((m) => m.code === 'A').length,
      leaveDays: own.filter((m) => ['V', 'U'].includes(m.code)).reduce((sum, m) => sum + (m.half ? 0.5 : 1), 0),
      longLunch: own.filter((m) => m.flags.includes('long_lunch')).length, longTea: own.filter((m) => m.flags.includes('long_tea')).length, shortHours: own.filter((m) => m.flags.includes('short_hours')).length,
      endMissing: timed.filter((m) => !m.outTime && m.day < today).length,
      days: own.map((m) => ({ day: m.day, code: m.code, half: m.half, leaveName: m.leaveName, inTime: m.inTime, lunchOut: m.lunchOut, lunchIn: m.lunchIn, teaOut: m.teaOut, teaIn: m.teaIn, outTime: m.outTime, workMinutes: m.workMinutes, lunchMinutes: m.lunchMinutes, teaMinutes: m.teaMinutes, flags: m.flags, source: m.source, note: m.regularised ? `Set by ${m.regularised.byName}: ${m.regularised.reason}` : m.ruleNote })),
    };
  });
  res.json({ success: true, month, label: R.monthLabel(month), today, rules: S.rulesOf(settings), rows });
});

// ---------- Leave ----------
const formatLeave = (leave) => ({
  id: String(leave._id), profileId: String(leave.employee), employeeName: leave.employeeName, type: leave.type, typeName: leave.typeName, paid: leave.paid,
  from: leave.from, to: leave.to, halfDay: leave.halfDay, days: leave.days, reason: leave.reason, status: leave.status,
  requestedByName: leave.requestedByName, approverRole: leave.approverRole, decidedByName: leave.decidedByName, decidedAt: leave.decidedAt,
  decisionNote: leave.decisionNote, cancelledByName: leave.cancelledByName, onCareSchedule: Boolean(leave.staffLeave), createdAt: leave.createdAt,
  selfApplied: Boolean(leave.selfApplied), hasForm: Boolean(leave.form), formName: leave.formName || '',
  kind: leave.kind || 'leave', shortWhen: leave.shortWhen || '', shortTime: leave.shortTime || '',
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
  // A short leave is a permission: nothing is marked, the day clock and the rules decide the day as usual.
  if (leave.kind === 'short') {
    Object.assign(leave, { status: 'Approved', decidedByName: req.user.name || '', decidedAt: new Date(), decisionNote: input.text(req.body?.note, 300) });
    await leave.save();
    logActivity(req, { area: 'attendance', action: 'Short leave approved', text: `${leave.employeeName}: short leave on ${leave.from} (${leave.shortWhen === 'late' ? 'coming in by' : 'leaving at'} ${leave.shortTime})`, refType: 'leave', refId: leave._id });
    return res.json({ success: true, leave: formatLeave(leave) });
  }
  const frozen = await S.frozenMonths([R.monthOf(leave.from), R.monthOf(leave.to)]);
  if (frozen.size) return fail(res, 409, S.FROZEN_MESSAGE([...frozen][0]));
  const granted = await grantLeave(req, leave, { person, settings, note: input.text(req.body?.note, 300) });
  if (granted.error) return fail(res, granted.status, granted.error);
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
  }
  await releaseLeave(req, leave);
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

// @route GET /api/hr/attendance/leaves/:id/form   The leave form photo the person sent with their request.
const leaveForm = asyncHandler(async (req, res) => {
  const leave = await findLeave(req.params.id);
  if (!leave?.form) return fail(res, 404, 'File not found');
  return sendHrFile(res, leave.form);
});

// ---------- Leave applying closed for the month (leaveBlock.js) ----------
const monthParam = (value) => (R.isMonth(value) ? value : todayOf().slice(0, 7));

// @route GET /api/hr/attendance/leave-blocks?month=YYYY-MM   Who cannot ask for leave this month, and who HR opened it for.
const leaveBlocks = asyncHandler(async (req, res) => {
  const month = monthParam(req.query.month);
  const settings = await loadSettings();
  const rows = await B.monthList({ people: await loadPeople(settings), settings, month });
  const type = settings.leaveBlockType || 'CL';
  res.json({ success: true, month, label: R.monthLabel(month), limit: Number(settings.leaveBlockAfter) || 0, type, typeName: settings.leaveTypes.find((t) => t.code === type)?.name || type, rows });
});

// @route POST /api/hr/attendance/leave-blocks/:profileId/unblock   { month, note }   The person can ask for leave again that month.
const unblockLeave = asyncHandler(async (req, res) => {
  const month = monthParam(req.body?.month);
  const profile = mongoose.isValidObjectId(req.params.profileId) ? await HrEmployee.findById(req.params.profileId) : null;
  if (!profile) return fail(res, 404, 'This person was not found');
  profile.leaveUnblocks = (profile.leaveUnblocks || []).filter((u) => u.month !== month).concat({ month, byName: req.user.name || '', at: new Date(), note: input.text(req.body?.note, 300) });
  await profile.save();
  logActivity(req, { area: 'attendance', action: 'Leave applying opened', text: `${profile.name} can ask for leave again in ${R.monthLabel(month)}`, refType: 'employee', refId: profile._id });
  res.json({ success: true });
});

// @route POST /api/hr/attendance/leave-blocks/:profileId/block   { month }   Takes back an opening (the limit applies again).
const reblockLeave = asyncHandler(async (req, res) => {
  const month = monthParam(req.body?.month);
  const profile = mongoose.isValidObjectId(req.params.profileId) ? await HrEmployee.findById(req.params.profileId) : null;
  if (!profile) return fail(res, 404, 'This person was not found');
  if (!(profile.leaveUnblocks || []).some((u) => u.month === month)) return fail(res, 409, 'Leave applying was not opened for this month');
  profile.leaveUnblocks = profile.leaveUnblocks.filter((u) => u.month !== month);
  await profile.save();
  logActivity(req, { area: 'attendance', action: 'Leave applying closed', text: `${profile.name}: the monthly limit applies again in ${R.monthLabel(month)}`, refType: 'employee', refId: profile._id });
  res.json({ success: true });
});

module.exports = { getDay, markDay, markAllPresent, getMonth, getHours, listLeaves, createLeave, approveLeave, rejectLeave, cancelLeave, getBalances, formatLeave, leaveForm, leaveBlocks, unblockLeave, reblockLeave };
