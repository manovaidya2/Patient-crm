const { asyncHandler } = require('../../../../middleware/errorHandler');
const { isSuperAdmin } = require('../../../../constants/platform');
const HrAttendance = require('../models/HrAttendance');
const { hrSystemState } = require('../../../middleware/hrAccess');
const { connectedRoles } = require('../../../connectors');
const { loadSettings, findPerson, ensureProfile } = require('../../../services/people');
const { buildPerson } = require('../../../utils/person');
const { today: todayOf, weekdayOf } = require('../../../utils/dates');
const { minutesOf } = require('../../../utils/input');
const { logActivity } = require('../../../services/activity');
const S = require('../service');
const R = require('../rules');
const D = require('../dayRules');
const { clockNow } = require('../selfRules');
const HrWfh = require('../models/HrWfh');
const N = require('../network');

// Where the person is pressing from (asked 2026-12-17): with "Office network only" on, Start day and End day work only
// from a saved office network, except on a work-from-home day HR marked. Lunch buttons work from anywhere.
const placeOf = async (req, settings, profileId, day) => {
  const ip = N.clientIp(req);
  const wfh = profileId ? Boolean(await HrWfh.exists({ employee: profileId, date: day })) : false;
  const required = Boolean(settings.officeNetworkOnly) && settings.officeNetworks.length > 0;
  const match = N.matchNetwork(ip, settings.officeNetworks);
  return { ip, wfh, required, network: match?.name || '', ok: !required || wfh || Boolean(match) };
};
const NOT_OFFICE = (kind) => `${kind === 'start' ? 'Start day' : 'End day'} works only on the office WiFi. Connect this phone or computer to the office WiFi and try again. If you work from home today, ask HR to mark it.`;

// Every staff member's own day, from their own panel (asked 2026-12-14): Start day -> Start lunch -> End lunch ->
// Tea break (one a day, after the lunch) -> End day. The time is the server's. The working clock stops during the
// lunch and the tea break, and the person's screen stays locked until the break is ended. What the day becomes (Present, Short
// leave, Half day, Absent) comes from the attendance rules in HR Settings (dayRules.js).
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

const offToday = (person, settings, day) => {
  const holiday = settings.holidays.find((h) => h.date === day) || null;
  const weeklyOff = Number.isInteger(person.weeklyOff) ? person.weeklyOff : settings.weeklyOff;
  return holiday ? `Holiday: ${holiday.name}` : weekdayOf(day) === weeklyOff ? 'Weekly off' : '';
};

// Today as the widget shows it, with what pressing a button right now would mean.
const view = async ({ person, settings, mark, day, profileId, place = null }) => {
  const now = clockNow();
  const rules = S.rulesOf(settings);
  const shift = { shiftStart: person.shiftStart || settings.shiftStart, shiftEnd: person.shiftEnd || settings.shiftEnd };
  const state = D.stateOf(mark);
  const used = profileId ? await S.shortLeavesUsed(profileId, day) : 0;
  const halvesUsed = profileId ? await S.halfDaysUsed(profileId, day) : 0;
  const onHalfLeave = Boolean(mark?.leave && mark?.half);
  const live = mark?.inTime ? D.minutesOfDay(mark, mark.outTime ? '' : now) : { work: 0, lunch: 0, tea: 0 };
  const preview = (extra) => { const r = D.evaluateDay({ ...shift, rules, shortLeavesUsed: used, halfDaysUsed: halvesUsed, onHalfLeave, inTime: mark?.inTime || now, lunchOut: mark?.lunchOut || '', lunchIn: mark?.lunchIn || '', teaOut: mark?.teaOut || '', teaIn: mark?.teaIn || '', ...extra }); return { code: r.code, note: r.note, cut: r.cut, shortHours: r.flags.includes('short_hours') }; };
  return {
    enabled: true, date: day, now, state,
    ...shift, cutoffs: D.cutoffs(shift.shiftStart, shift.shiftEnd, rules),
    rules: { lunchMinutes: rules.lunchMinutes, teaMinutes: rules.teaMinutes, shortLeavesFree: rules.shortLeavesFree, shortLeavesUsed: used, halfDaysFree: rules.halfDaysFree, halfDaysUsed: halvesUsed, fullDayHours: rules.fullDayHours },
    offToday: offToday(person, settings, day),
    place: place ? { required: place.required, ok: place.ok, wfh: place.wfh, network: place.network } : null,
    workMinutes: live.work ?? 0, lunchMinutesSoFar: live.lunch ?? 0, teaMinutesSoFar: live.tea ?? 0,
    // The tea break comes once a day, after the lunch is over.
    canTea: state === 'working' && Boolean(mark?.lunchOut && mark?.lunchIn) && !mark?.teaOut,
    mark: mark ? { code: mark.code, half: Boolean(mark.half), inTime: mark.inTime || '', lunchOut: mark.lunchOut || '', lunchIn: mark.lunchIn || '', teaOut: mark.teaOut || '', teaIn: mark.teaIn || '', outTime: mark.outTime || '', note: mark.ruleNote || '', chargedTo: mark.chargedTo || '', shortLeave: mark.shortLeave || 0, flags: mark.flags || [] } : null,
    // What a press now would do (shown before the person confirms).
    ifStartNow: state === 'not_started' ? preview({}) : null,
    ifEndNow: ['working', 'lunch', 'tea'].includes(state) ? preview({ outTime: now }) : null,
  };
};

// @route GET /api/hr/self/today
const today = asyncHandler(async (req, res) => {
  const me = await whoAmI(req);
  if (me.reason) return res.json({ success: true, enabled: false, reason: me.reason });
  const day = todayOf();
  const mark = me.found.profile ? await HrAttendance.findOne({ employee: me.found.profile._id, date: day }).lean() : null;
  const place = await placeOf(req, me.settings, me.found.profile?._id, day);
  res.json({ success: true, ...(await view({ ...me, mark, day, profileId: me.found.profile?._id, place })) });
});

const WORDS = { start: 'started the day', 'lunch-start': 'went for lunch', 'lunch-end': 'came back from lunch', 'tea-start': 'went for a tea break', 'tea-end': 'came back from the tea break', end: 'ended the day' };
const ACTIONS = { start: 'Started day', 'lunch-start': 'Lunch started', 'lunch-end': 'Lunch ended', 'tea-start': 'Tea break started', 'tea-end': 'Tea break ended', end: 'Ended day' };
// @route POST /api/hr/self/start | lunch-start | lunch-end | tea-start | tea-end | end
const act = (kind) => asyncHandler(async (req, res) => {
  const me = await whoAmI(req);
  if (me.reason) return fail(res, 403, me.reason === 'hr_off' ? 'Marking your day is switched off right now.' : 'Your login does not mark attendance.');
  const day = todayOf();
  const now = clockNow();
  if (await S.isFrozen(R.monthOf(day))) return fail(res, 409, 'This month\'s payroll is approved, so attendance is locked. Ask HR.');
  const profile = await ensureProfile(String(req.user._id), req);
  const { person, settings } = me;
  const place = await placeOf(req, settings, profile._id, day);
  if (['start', 'end'].includes(kind) && !place.ok) return fail(res, 403, NOT_OFFICE(kind));
  const where = { wfh: place.wfh, ip: place.ip, network: place.wfh ? 'Work from home' : place.network };
  let doc = await HrAttendance.findOne({ employee: profile._id, date: day });
  const state = D.stateOf(doc);
  const keep = () => doc.history.push({ at: new Date(), byName: doc.byName, code: doc.code, inTime: doc.inTime, outTime: doc.outTime, note: `${doc.note || ''}${doc.lunchOut ? ` lunch ${doc.lunchOut}-${doc.lunchIn || ''}` : ''}${doc.teaOut ? ` tea ${doc.teaOut}-${doc.teaIn || ''}` : ''}`.trim() });

  if (kind === 'start') {
    if (state !== 'not_started') return fail(res, 409, `You already started your day at ${doc.inTime}.`);
    if (doc && ['V', 'U'].includes(doc.code) && !doc.half) return fail(res, 409, 'You are on leave today. If you came in, ask HR to change it.');
    if (doc && doc.code === 'A') return fail(res, 409, 'HR has marked you absent today. If you came in, ask HR to change it.');
    if (!doc) doc = new HrAttendance({ employee: profile._id, date: day, code: 'P' }); else keep();
    const off = offToday(person, settings, day);
    Object.assign(doc, { inTime: now, note: doc.note || (off ? `Worked on ${off.toLowerCase()}` : ''), source: doc.leave ? doc.source : 'self', byName: req.user.name || '', wfh: where.wfh, inIp: where.ip, inNetwork: where.network });
  } else if (kind === 'lunch-start') {
    if (state === 'not_started') return fail(res, 409, 'Start your day first.');
    if (state === 'ended') return fail(res, 409, 'Your day has ended.');
    if (state === 'lunch') return fail(res, 409, `You are already at lunch since ${doc.lunchOut}.`);
    if (state === 'tea') return fail(res, 409, 'End your tea break first.');
    if (doc.lunchOut) return fail(res, 409, `You already took lunch today (${doc.lunchOut} to ${doc.lunchIn}). Ask HR if that is wrong.`);
    if (minutesOf(now) <= minutesOf(doc.inTime)) return fail(res, 409, 'Lunch can start a minute after the day starts.');
    keep(); Object.assign(doc, { lunchOut: now, byName: req.user.name || '' });
  } else if (kind === 'lunch-end') {
    if (state !== 'lunch') return fail(res, 409, 'You are not at lunch.');
    keep(); Object.assign(doc, { lunchIn: now, byName: req.user.name || '' });
  } else if (kind === 'tea-start') {
    if (state === 'not_started') return fail(res, 409, 'Start your day first.');
    if (state === 'ended') return fail(res, 409, 'Your day has ended.');
    if (state === 'lunch') return fail(res, 409, 'End your lunch first.');
    if (state === 'tea') return fail(res, 409, `You are already on your tea break since ${doc.teaOut}.`);
    if (doc.teaOut) return fail(res, 409, `You already took your tea break today (${doc.teaOut} to ${doc.teaIn}). Ask HR if that is wrong.`);
    if (!doc.lunchOut || !doc.lunchIn) return fail(res, 409, 'The tea break comes after lunch. Take your lunch first.');
    keep(); Object.assign(doc, { teaOut: now, byName: req.user.name || '' });
  } else if (kind === 'tea-end') {
    if (state !== 'tea') return fail(res, 409, 'You are not on a tea break.');
    keep(); Object.assign(doc, { teaIn: now, byName: req.user.name || '' });
  } else {
    if (state === 'not_started') return fail(res, 409, 'Start your day first.');
    if (state === 'ended') return fail(res, 409, `You already ended your day at ${doc.outTime}.`);
    if (minutesOf(now) <= minutesOf(doc.inTime)) return fail(res, 409, 'Your day can end only after the minute it started.');
    keep();
    // Ended while at lunch or on the tea break: the break ends with the day.
    Object.assign(doc, { outTime: now, ...(state === 'lunch' ? { lunchIn: now } : {}), ...(state === 'tea' ? { teaIn: now } : {}), byName: req.user.name || '', outIp: where.ip, outNetwork: where.network, ...(where.wfh ? { wfh: true } : {}) });
  }
  await S.applyDayRules(doc, { person, settings });
  await doc.save();
  logActivity(req, { area: 'attendance', action: ACTIONS[kind], text: `${req.user.name} ${WORDS[kind]} at ${now}${['start', 'end'].includes(kind) && doc.ruleNote ? ` (${doc.ruleNote})` : ''}`, refType: 'employee', refId: profile._id });
  res.json({ success: true, ...(await view({ person, settings, mark: doc.toObject(), day, profileId: profile._id, place })) });
});

module.exports = { whoAmI, today, start: act('start'), lunchStart: act('lunch-start'), lunchEnd: act('lunch-end'), teaStart: act('tea-start'), teaEnd: act('tea-end'), end: act('end') };
