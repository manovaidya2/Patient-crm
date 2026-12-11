const { asyncHandler } = require('../../../../middleware/errorHandler');
const { isSuperAdmin } = require('../../../../constants/platform');
const HrAttendance = require('../models/HrAttendance');
const { hrSystemState } = require('../../../middleware/hrAccess');
const { connectedRoles } = require('../../../connectors');
const { loadSettings, findPerson, ensureProfile } = require('../../../services/people');
const { buildPerson } = require('../../../utils/person');
const { today: todayOf, weekdayOf } = require('../../../utils/dates');
const { logActivity } = require('../../../services/activity');
const S = require('../service');
const R = require('../rules');
const { clockNow, planStart, planEnd, workedText } = require('../selfRules');

const fail = (res, status, message) => res.status(status).json({ success: false, message });

// The signed-in person as an employee, or why they cannot mark their own day.
const whoAmI = async (req) => {
  if (isSuperAdmin(req.user)) return { reason: 'owner' };
  if (!connectedRoles().includes(req.user.role)) return { reason: 'not_staff' };
  const system = await hrSystemState();
  if (!system.on) return { reason: 'hr_off' };
  const found = await findPerson(String(req.user._id));
  if (!found) return { reason: 'not_staff' };
  const settings = await loadSettings();
  const person = buildPerson({ user: found.user, profile: found.profile?.toObject ? found.profile.toObject() : found.profile, settings });
  if (person.excluded) return { reason: 'not_staff' };
  if (person.status === 'exited') return { reason: 'exited' };
  return { found, person, settings };
};

// Today as the widget shows it.
const view = ({ person, settings, mark, day }) => {
  const holiday = settings.holidays.find((h) => h.date === day) || null;
  const weeklyOff = Number.isInteger(person.weeklyOff) ? person.weeklyOff : settings.weeklyOff;
  return {
    enabled: true,
    date: day,
    now: clockNow(),
    shiftStart: person.shiftStart,
    shiftEnd: person.shiftEnd,
    graceMinutes: settings.graceMinutes,
    offToday: holiday ? `Holiday: ${holiday.name}` : weekdayOf(day) === weeklyOff ? 'Weekly off' : '',
    mark: mark ? { code: mark.code, half: Boolean(mark.half), inTime: mark.inTime || '', outTime: mark.outTime || '', source: mark.source, worked: workedText(mark.inTime, mark.outTime) } : null,
  };
};

// @route GET /api/hr/self/today   Any logged-in staff member: their own day.
const today = asyncHandler(async (req, res) => {
  const me = await whoAmI(req);
  if (me.reason) return res.json({ success: true, enabled: false, reason: me.reason });
  const day = todayOf();
  const mark = me.found.profile ? await HrAttendance.findOne({ employee: me.found.profile._id, date: day }).lean() : null;
  res.json({ success: true, ...view({ ...me, mark, day }) });
});

const markSelf = (kind) => asyncHandler(async (req, res) => {
  const me = await whoAmI(req);
  if (me.reason) return fail(res, 403, me.reason === 'hr_off' ? 'Marking your day is switched off right now.' : 'Your login does not mark attendance.');
  const day = todayOf();
  const time = clockNow();
  if (await S.isFrozen(R.monthOf(day))) return fail(res, 409, 'This month\'s payroll is approved, so attendance is locked. Ask HR.');
  const profile = await ensureProfile(String(req.user._id), req);
  const mark = await HrAttendance.findOne({ employee: profile._id, date: day });
  const { person, settings } = me;
  let doc = mark;

  if (kind === 'start') {
    const holiday = settings.holidays.some((h) => h.date === day);
    const weeklyOff = Number.isInteger(person.weeklyOff) ? person.weeklyOff : settings.weeklyOff;
    const plan = planStart({ mark, inTime: time, shiftStart: person.shiftStart, graceMinutes: settings.graceMinutes, offToday: holiday ? 'O' : weekdayOf(day) === weeklyOff ? 'W' : '' });
    if (plan.error) return fail(res, 409, plan.error);
    if (!doc) doc = new HrAttendance({ employee: profile._id, date: day });
    else doc.history.push({ at: new Date(), byName: doc.byName, code: doc.code, inTime: doc.inTime, outTime: doc.outTime, note: doc.note });
    // A half-day leave keeps its code; otherwise the start time decides Present or Late.
    const keepLeave = doc.half && ['V', 'U'].includes(doc.code);
    Object.assign(doc, { code: keepLeave ? doc.code : plan.code, inTime: time, note: doc.note || plan.note, source: doc.leave ? doc.source : 'self', byName: req.user.name || '' });
  } else {
    const plan = planEnd({ mark, outTime: time });
    if (plan.error) return fail(res, 409, plan.error);
    doc.history.push({ at: new Date(), byName: doc.byName, code: doc.code, inTime: doc.inTime, outTime: doc.outTime, note: doc.note });
    Object.assign(doc, { outTime: time, byName: req.user.name || '' });
  }
  await doc.save();
  logActivity(req, { area: 'attendance', action: kind === 'start' ? 'Started day' : 'Ended day', text: `${req.user.name} ${kind === 'start' ? 'started the day' : 'ended the day'} at ${time}${kind === 'start' && doc.code === 'L' ? ' (late)' : ''}`, refType: 'employee', refId: profile._id });
  res.json({ success: true, ...view({ person, settings, mark: doc.toObject(), day }) });
});

module.exports = { today, start: markSelf('start'), end: markSelf('end') };
