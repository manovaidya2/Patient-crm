// Closing the day by itself (asked 2026-12-21: "agar present mark kar de and end day mark nhi kare to 7:30 m apne aap
// end ho jaaye day ... agar start karna bhul jaaye and mark hi nhi kare to absent mark ho"). Half an hour after a
// person's shift ends (7:30 pm for the 10 to 7 shift):
//  - a day that was started but not ended is ended at the shift end (an open lunch or tea break ends with it), and
//    the attendance rules work the day out as if End day had been pressed then; the day is flagged 'auto_end';
//  - a working day with no Start day and no leave becomes Absent, when HR Settings says unmarked days are Absent
//    (on and after its "Absent from" day). Only people with a login: they mark their own day.
// It runs every minute and is safe to run twice. A server that was down at 7:30 catches up: days that were started
// and never ended are closed for the last two days as well.
const HrAttendance = require('./models/HrAttendance');
const HrEmployee = require('../../models/HrEmployee');
const { loadSettings, loadPeople } = require('../../services/people');
const { hrSystemState } = require('../../middleware/hrAccess');
const { logActivity } = require('../../services/activity');
const { today: todayOf, addDays } = require('../../utils/dates');
const { minutesOf } = require('../../utils/input');
const { clockNow } = require('./selfRules');
const S = require('./service');
const R = require('./rules');

// The day closes this many minutes after the shift ends.
const CLOSE_AFTER_MINUTES = 30;
// Days back that are still closed after a server was down (today, yesterday and the day before).
const CATCH_UP_DAYS = 2;
const AUTO_END_FLAG = 'auto_end';
const SYSTEM = 'System';

const clock = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const clock12 = (hhmm) => { const m = minutesOf(hhmm); const h = Math.floor(m / 60); return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
const shiftEndOf = (person, settings) => person?.shiftEnd || settings.shiftEnd || '19:00';
// When a person's day closes: 'HH:MM' (never past 23:59).
const closeTimeOf = (person, settings) => clock(Math.min(minutesOf(shiftEndOf(person, settings)) + CLOSE_AFTER_MINUTES, 23 * 60 + 59));
// Has this person's day closed? An earlier day always has; today once the clock reaches the close time.
const isClosed = (day, { today, now, person, settings }) => day < today || (day === today && now >= closeTimeOf(person, settings));

// The End a day gets when nobody pressed End day: the shift end, or a minute after the last time on the record when
// something was pressed after the shift end. Returns the fields to set.
const autoEndOf = (mark, shiftEnd) => {
  const times = [mark.inTime, mark.lunchOut, mark.lunchIn, mark.teaOut, mark.teaIn].filter(Boolean).map(minutesOf);
  const out = clock(Math.min(Math.max(minutesOf(shiftEnd), Math.max(...times) + 1), 23 * 60 + 59));
  return {
    outTime: out,
    ...(mark.lunchOut && !mark.lunchIn ? { lunchIn: out } : {}),
    ...(mark.teaOut && !mark.teaIn ? { teaIn: out } : {}),
  };
};

// HR Settings counts a day with nothing marked as Absent on this day.
const absentRuleOn = (settings, day) => Boolean(R.absentFromDay(settings) && day >= R.absentFromDay(settings));
// Who should get an Absent today: a login, at work that day (not off, not a holiday, not on leave), nothing marked,
// and the day has closed for them. { due: [people], waiting: how many are still inside their shift }.
const absentToday = ({ people, marks, settings, today, now }) => {
  if (!absentRuleOn(settings, today)) return { due: [], waiting: 0 };
  const holidays = S.holidaySet(settings);
  const empty = S.peopleBetween(people, today, today).filter((p) => p.hasLogin && p.loginActive !== false && p.status !== 'exited'
    && (!p.joiningDate || p.joiningDate <= today)
    && !R.autoCode(today, { holidays, weeklyOff: S.weeklyOffOf(p, settings) })
    && !(p.profileId && marks.get(p.profileId)?.get(today)));
  const due = empty.filter((p) => isClosed(today, { today, now, person: p, settings }));
  return { due, waiting: empty.length - due.length };
};

// Days whose Absent round is finished (nobody left inside their shift): not looked at again until midnight.
const absentDone = new Set();

let running = false;
// One round. `io`: the socket server, so open HR pages refresh. Returns { ended, absent } (how many were written).
const closeDays = async ({ io = null, date = new Date() } = {}) => {
  if (running) return { ended: 0, absent: 0, busy: true };
  running = true;
  try {
    if (!(await hrSystemState()).on) return { ended: 0, absent: 0 };
    const today = todayOf(date);
    const now = clockNow(date);
    const days = Array.from({ length: CATCH_UP_DAYS + 1 }, (_, i) => addDays(today, -i));
    // Quick look first (two small reads): before the earliest close of the day (the office's, or an earlier shift of
    // one person) only the last two days are looked at, and usually nothing is open there.
    const settings = await loadSettings();
    const ownEnds = (await HrEmployee.distinct('shiftEnd')).filter((t) => /^\d{2}:\d{2}$/.test(String(t || '')));
    const earliestClose = Math.min(...[settings.shiftEnd, ...ownEnds].map((end) => minutesOf(closeTimeOf({ shiftEnd: end }, settings))));
    const todayDue = minutesOf(now) >= earliestClose;
    const open = await HrAttendance.find({ date: { $in: todayDue ? days : days.slice(1) }, inTime: { $nin: ['', null] }, outTime: { $in: ['', null] } });
    const absentDue = todayDue && !absentDone.has(today) && absentRuleOn(settings, today);
    if (!open.length && !absentDue) return { ended: 0, absent: 0 };
    const people = await loadPeople(settings);
    const byProfile = new Map(people.filter((p) => p.profileId).map((p) => [p.profileId, p]));
    const frozen = await S.frozenMonths(days.map(R.monthOf));
    const req = { user: { _id: null, name: SYSTEM }, app: { get: (key) => (key === 'io' ? io : null) } };
    let ended = 0;
    let absent = 0;

    // 1. Days started and not ended.
    for (const doc of open) {
      const person = byProfile.get(String(doc.employee));
      if (!person || frozen.has(R.monthOf(doc.date))) continue;
      if (!isClosed(doc.date, { today, now, person, settings })) continue;
      const end = autoEndOf(doc, shiftEndOf(person, settings));
      doc.history.push({ at: new Date(), byName: doc.byName, code: doc.code, inTime: doc.inTime, outTime: doc.outTime, note: `${doc.note || ''}${doc.lunchOut ? ` lunch ${doc.lunchOut}-${doc.lunchIn || ''}` : ''}${doc.teaOut ? ` tea ${doc.teaOut}-${doc.teaIn || ''}` : ''}`.trim() });
      const said = `End day was not pressed: the system ended the day at ${clock12(end.outTime)}`;
      Object.assign(doc, end, { byName: SYSTEM, outNetwork: 'Ended by the system', note: [doc.note, said].filter(Boolean).join(' · ').slice(0, 300) });
      // eslint-disable-next-line no-await-in-loop
      await S.applyDayRules(doc, { person, settings });
      doc.flags = [...new Set([...(doc.flags || []), AUTO_END_FLAG])];
      // eslint-disable-next-line no-await-in-loop
      await doc.save();
      ended += 1;
      logActivity(req, { area: 'attendance', action: 'Day ended by the system', text: `${person.name}: ${said} (${doc.date})`, refType: 'employee', refId: doc.employee });
    }

    // 2. No Start day today: Absent (HR Settings "Unmarked days: Absent").
    if (absentDue && !frozen.has(R.monthOf(today))) {
      const profileIds = people.map((p) => p.profileId).filter(Boolean);
      const marks = await S.marksFor(profileIds, today, today);
      const { ensureProfile } = require('../../services/people');
      const { due, waiting } = absentToday({ people, marks, settings, today, now });
      for (const person of due) {
        // eslint-disable-next-line no-await-in-loop
        const profile = await ensureProfile(person.id, req);
        if (!profile) continue;
        const note = `No Start day by ${clock12(closeTimeOf(person, settings))}: marked Absent by the system`;
        // Written only when the day is still empty (a leave or a Start day that came in meanwhile is never replaced).
        // eslint-disable-next-line no-await-in-loop
        const done = await HrAttendance.updateOne({ employee: profile._id, date: today }, { $setOnInsert: { employee: profile._id, date: today, code: 'A', source: 'hr', byName: SYSTEM, note } }, { upsert: true });
        if (!done.upsertedCount) continue;
        absent += 1;
        logActivity(req, { area: 'attendance', action: 'Marked absent by the system', text: `${person.name}: ${note} (${today})`, refType: 'employee', refId: profile._id });
      }
      if (!waiting) { absentDone.clear(); absentDone.add(today); }
    }
    return { ended, absent };
  } catch (error) {
    console.error('HR day close failed:', error.message);
    return { ended: 0, absent: 0, error: error.message };
  } finally {
    running = false;
  }
};

let timer = null;
const start = (io = null) => {
  if (timer || process.env.NODE_ENV === 'test') return;
  const tick = () => { closeDays({ io }); };
  timer = setInterval(tick, 60 * 1000);
  timer.unref?.();
  setTimeout(tick, 20 * 1000).unref?.();
};
const stop = () => { if (timer) clearInterval(timer); timer = null; };

module.exports = { start, stop, closeDays, autoEndOf, absentToday, closeTimeOf, isClosed, AUTO_END_FLAG, CLOSE_AFTER_MINUTES, _reset: () => absentDone.clear() };
