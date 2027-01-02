const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { asyncHandler } = require('../../../../middleware/errorHandler');
const HrLeave = require('../models/HrLeave');
const { ensureProfile } = require('../../../services/people');
const { logActivity } = require('../../../services/activity');
const { hrUpload, storedPath, sendHrFile } = require('../../../utils/upload');
const { today: todayOf, addDays } = require('../../../utils/dates');
const input = require('../../../utils/input');
const R = require('../rules');
const S = require('../service');
const B = require('../leaveBlock');
const { whoAmI } = require('./selfController');
const { formatLeave } = require('./attendanceController');

// Leave from the person's own panel (asked 2026-12-17): they see their leave and balance, ask for leave with a photo of
// the filled leave form, and HR approves it in Attendance & Leave > Leave requests. Applying closes for a month after
// the set number of casual leave days (leaveBlock.js) until HR opens it again.
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const FOLDER = 'leave-forms';
// How far back a leave can be asked for (a sick day is often asked after it).
const BACK_DAYS = 30;

const clockOf = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
// The short-leave window of a person's shift (HR Settings): coming in after the grace and before the short-leave limit,
// or leaving within the early short-leave minutes before the end.
const shortWindow = (person, settings) => {
  const start = input.minutesOf(person.shiftStart || settings.shiftStart);
  const end = input.minutesOf(person.shiftEnd || settings.shiftEnd);
  return {
    shiftStart: clockOf(start), shiftEnd: clockOf(end), lateUntil: clockOf(start + Number(settings.shortLeaveUntilMinutes || 0)),
    earlyFrom: clockOf(end - Number(settings.earlyShortLeaveMinutes || 0)), free: Number(settings.shortLeavesFree) || 0, cut: Number(settings.shortLeaveCutDays) || 0,
  };
};

const removeUpload = (file) => { if (file?.path) fs.promises.unlink(file.path).catch(() => {}); };
const mine = (leave) => ({ ...formatLeave(leave), hasForm: Boolean(leave.form) });

// The days of a leave for this person (weekly offs and holidays left out).
const spanOf = (person, settings, from, to, halfDay) => {
  const holidays = S.holidaySet(settings);
  const weeklyOff = S.weeklyOffOf(person, settings);
  return R.leaveDays({ from, to, halfDay, isOff: (day) => Boolean(R.autoCode(day, { holidays, weeklyOff })) });
};

// @route GET /api/hr/self/leaves   My leave: balances, requests, and whether applying is open this month.
const myLeaves = asyncHandler(async (req, res) => {
  const me = await whoAmI(req);
  if (me.reason) return res.json({ success: true, enabled: false, reason: me.reason });
  const today = todayOf();
  const year = today.slice(0, 4);
  const profile = me.found.profile || null;
  const [use, leaves, block] = await Promise.all([
    profile ? S.leaveUse([profile._id], year) : new Map(),
    profile ? HrLeave.find({ employee: profile._id, from: { $gte: `${Number(year) - 1}-01-01` } }).sort({ from: -1 }).limit(60).lean() : [],
    B.monthState({ profile, person: me.person, settings: me.settings, month: R.monthOf(today) }),
  ]);
  const order = { Pending: 0, Approved: 1, Rejected: 2, Cancelled: 3 };
  res.json({
    success: true, enabled: true, today, earliest: addDays(today, -BACK_DAYS),
    types: me.settings.leaveTypes,
    balances: S.balancesOf(me.person, me.settings, profile ? use.get(String(profile._id)) : null, year, R.monthOf(today)),
    block,
    short: shortWindow(me.person, me.settings),
    leaves: leaves.map(mine).sort((a, b) => (a.status === 'Pending' ? 0 : 1) - (b.status === 'Pending' ? 0 : 1) || b.from.localeCompare(a.from) || order[a.status] - order[b.status]),
  });
});

// The form photo arrives as multipart (field `form`); a refused file says why instead of a server error.
const formUpload = (req, res, next) => hrUpload(FOLDER).single('form')(req, res, (error) => {
  if (!error) return next();
  return fail(res, 400, error.code === 'LIMIT_FILE_SIZE' ? 'The form is too big: send a file under 10 MB' : 'Send the form as a photo (JPG, PNG) or a PDF');
});

// @route POST /api/hr/self/leaves   multipart { type, from, to, halfDay, reason, form (file, required) }
const applyLeave = [formUpload, asyncHandler(async (req, res) => {
  const refuse = (status, message) => { removeUpload(req.file); return fail(res, status, message); };
  const me = await whoAmI(req);
  if (me.reason) return refuse(403, me.reason === 'hr_off' ? 'Leave requests are switched off right now.' : 'Your login does not ask for leave here. Ask HR.');
  const { person, settings } = me;
  const body = req.body || {};
  const today = todayOf();
  const from = input.day(body.from);
  const halfDay = body.halfDay === true || body.halfDay === 'true';
  const to = halfDay ? from : input.day(body.to || body.from);
  const reason = input.text(body.reason, 500);
  if (body.kind === 'short') return applyShort(req, res, { me, from, reason, refuse, today });
  if (!from || !to) return refuse(400, 'Choose the leave dates');
  if (to < from) return refuse(400, 'The leave cannot end before it starts');
  if (from < addDays(today, -BACK_DAYS)) return refuse(400, `Leave can be asked for up to ${BACK_DAYS} days back. For older days ask HR.`);
  if (from.slice(0, 4) !== to.slice(0, 4)) return refuse(400, 'A leave cannot cross the year end. Ask twice: up to 31 December, and from 1 January.');
  const type = settings.leaveTypes.find((t) => t.code === body.type);
  if (!type) return refuse(400, 'Choose the leave type');
  if (!reason) return refuse(400, 'Write the reason for the leave');
  if (!req.file) return refuse(400, 'Add a photo of the filled leave form');
  if (!S.peopleBetween([person], from, to).length) return refuse(400, 'You are not working on these days');
  const span = spanOf(person, settings, from, to, halfDay);
  if (!span.count) return refuse(400, 'These days are all weekly offs or holidays: no leave is needed');
  const frozen = await S.frozenMonths(B.monthsOf(from, to));
  if (frozen.size) return refuse(409, `Payroll for ${R.monthLabel([...frozen][0])} is closed. Ask HR for leave in that month.`);
  const profile = await ensureProfile(String(req.user._id), req);
  if (!profile) return refuse(403, 'Your login does not ask for leave here. Ask HR.');
  const clash = await HrLeave.findOne({ employee: profile._id, status: { $in: ['Pending', 'Approved'] }, from: { $lte: to }, to: { $gte: from } }).lean();
  if (clash) return refuse(409, `You already have a${clash.status === 'Pending' ? ' waiting' : 'n approved'} leave from ${clash.from}${clash.to !== clash.from ? ` to ${clash.to}` : ''}.`);
  // Closed months, and casual leave beyond the month's limit.
  const months = [...new Set([R.monthOf(today), ...B.monthsOf(from, to)])];
  const states = await Promise.all(months.map((month) => B.monthState({ profile, person, settings, month })));
  const blocked = B.refusal({ states, leave: { type: type.code, from, to, halfDay }, person, settings });
  if (blocked) return refuse(409, blocked);
  // The balance of a type that keeps one: what is earned by the leave's month, less what is used or asked for.
  if (Number(type.daysPerYear) > 0) {
    const year = from.slice(0, 4);
    const slot = (await S.leaveUse([profile._id], year)).get(String(profile._id))?.[type.code] || { used: 0, pending: 0 };
    const left = R.accruedLeave({ daysPerYear: type.daysPerYear, joiningDate: person.joiningDate, uptoMonth: R.monthOf(to) }) - slot.used - slot.pending;
    if (span.count > left) {
      const unpaid = settings.leaveTypes.find((t) => t.paid === false);
      return refuse(409, `You have ${Math.max(left, 0)} day${left === 1 ? '' : 's'} of ${type.name} left for these dates${slot.pending ? ' (counting your waiting requests)' : ''}. Ask for fewer days${unpaid ? ` or ${unpaid.name}` : ''}.`);
    }
  }
  const leave = await HrLeave.create({
    employee: profile._id, employeeName: person.name, type: type.code, typeName: type.name, paid: type.paid !== false,
    from, to, halfDay, days: span.count, reason, requestedByName: req.user.name || '', selfApplied: true,
    form: storedPath(FOLDER, req.file), formName: path.basename(String(req.file.originalname || 'leave-form')).slice(0, 120),
  });
  logActivity(req, { area: 'attendance', action: 'Leave requested', text: `${person.name} asked for ${type.code} ${from}${to !== from ? ` to ${to}` : ''} (${span.count} day${span.count === 1 ? '' : 's'}) from their own panel`, refType: 'leave', refId: leave._id });
  res.status(201).json({ success: true, leave: mine(leave) });
})];

// A short leave asked for ahead: one day, coming late (in by shortTime) or leaving early (at shortTime), inside the
// short-leave window. Approval marks nothing; the free short leaves and the pay cut follow the attendance rules.
const applyShort = async (req, res, { me, from, reason, refuse, today }) => {
  const { person, settings } = me;
  const when = ['late', 'early'].includes(req.body?.shortWhen) ? req.body.shortWhen : '';
  const time = input.time(req.body?.shortTime);
  if (!from) return refuse(400, 'Choose the day');
  if (from < today) return refuse(400, 'A short leave is asked for today or a later day');
  if (!when) return refuse(400, 'Choose: coming late or leaving early');
  if (!time) return refuse(400, when === 'late' ? 'Write the time you will come in' : 'Write the time you will leave');
  if (!reason) return refuse(400, 'Write the reason');
  if (!req.file) return refuse(400, 'Add a photo of the filled leave form');
  const w = shortWindow(person, settings);
  const t = input.minutesOf(time);
  if (when === 'late' && (t <= input.minutesOf(w.shiftStart) || t >= input.minutesOf(w.lateUntil))) return refuse(400, `Coming in must be after ${w.shiftStart} and before ${w.lateUntil}. From ${w.lateUntil} it is a half day: ask for a half day instead.`);
  if (when === 'early' && (t < input.minutesOf(w.earlyFrom) || t >= input.minutesOf(w.shiftEnd))) return refuse(400, `Leaving must be from ${w.earlyFrom} and before ${w.shiftEnd}. Earlier than ${w.earlyFrom} it is a half day: ask for a half day instead.`);
  if (!S.peopleBetween([person], from, from).length) return refuse(400, 'You are not working on this day');
  if (spanOf(person, settings, from, from, false).count === 0) return refuse(400, 'This day is a weekly off or a holiday');
  const profile = await ensureProfile(String(req.user._id), req);
  if (!profile) return refuse(403, 'Your login does not ask for leave here. Ask HR.');
  const clash = await HrLeave.findOne({ employee: profile._id, status: { $in: ['Pending', 'Approved'] }, from: { $lte: from }, to: { $gte: from } }).lean();
  if (clash) return refuse(409, `You already have a${clash.status === 'Pending' ? ' waiting' : 'n approved'} ${clash.kind === 'short' ? 'short leave' : 'leave'} on ${from}.`);
  const states = await Promise.all([...new Set([R.monthOf(today), R.monthOf(from)])].map((month) => B.monthState({ profile, person, settings, month })));
  const closed = states.find((s) => s.blocked);
  if (closed) return refuse(409, B.refusal({ states, leave: { type: 'SHORT', from, to: from, halfDay: false }, person, settings }));
  const leave = await HrLeave.create({
    employee: profile._id, employeeName: person.name, type: 'SHORT', typeName: 'Short leave', paid: true, kind: 'short', shortWhen: when, shortTime: time,
    from, to: from, halfDay: false, days: 0, reason, requestedByName: req.user.name || '', selfApplied: true,
    form: storedPath(FOLDER, req.file), formName: path.basename(String(req.file.originalname || 'leave-form')).slice(0, 120),
  });
  logActivity(req, { area: 'attendance', action: 'Short leave requested', text: `${person.name} asked for a short leave on ${from} (${when === 'late' ? 'coming in by' : 'leaving at'} ${time}) from their own panel`, refType: 'leave', refId: leave._id });
  return res.status(201).json({ success: true, leave: mine(leave) });
};

const ownLeave = async (req) => {
  if (!mongoose.isValidObjectId(req.params.id)) return null;
  const me = await whoAmI(req);
  if (me.reason || !me.found.profile) return null;
  return HrLeave.findOne({ _id: req.params.id, employee: me.found.profile._id });
};

// @route POST /api/hr/self/leaves/:id/cancel   Takes back my own request while it waits.
const cancelMyLeave = asyncHandler(async (req, res) => {
  const leave = await ownLeave(req);
  if (!leave) return fail(res, 404, 'This leave request was not found');
  if (leave.status !== 'Pending') return fail(res, 409, leave.status === 'Approved' ? 'This leave is already approved. Ask HR to cancel it.' : `This leave is already ${leave.status.toLowerCase()}`);
  Object.assign(leave, { status: 'Cancelled', cancelledByName: req.user.name || '' });
  await leave.save();
  logActivity(req, { area: 'attendance', action: 'Leave cancelled', text: `${leave.employeeName} took back the request for ${leave.type} ${leave.from}`, refType: 'leave', refId: leave._id });
  res.json({ success: true, leave: mine(leave) });
});

// @route GET /api/hr/self/leaves/:id/form   The form photo of my own request.
const myLeaveForm = asyncHandler(async (req, res) => {
  const leave = await ownLeave(req);
  if (!leave?.form) return fail(res, 404, 'File not found');
  return sendHrFile(res, leave.form);
});

module.exports = { myLeaves, applyLeave, cancelMyLeave, myLeaveForm, BACK_DAYS };
