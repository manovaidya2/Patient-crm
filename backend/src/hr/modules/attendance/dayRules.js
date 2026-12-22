// The attendance rules of one day (asked 2026-12-14): what a start time, a lunch and an end time make of the day.
// Every limit comes from HR Settings and is counted in minutes from the person's own shift, so one set of rules fits
// every shift. Pure functions: no database.
const { minutesOf } = require('../../utils/input');

// There is no separate "Late" (asked 2026-12-14: "late ki jagah short"): after the grace minutes a start is a
// Short leave, and after the short-leave limit a Half day. A short-leave day is kept with the code L (shown as S).
const ARRIVAL_TEXT = { on_time: 'On time', short_leave: 'Short leave', half_day: 'Half day', absent: 'Absent' };
const clock12 = (clock) => { const m = minutesOf(clock); const h = Math.floor(m / 60); return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
const cutWords = (part) => (part === 0.25 ? "a quarter day's" : part === 0.5 ? "half a day's" : part === 1 ? "a day's" : `${part} of a day's`);
const span = (minutes) => `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;

// What the start time means. Within the grace: on time. After it and BEFORE the short-leave limit: Short leave (the
// limit itself, 12:00, is already a Half day). Before the half-day limit (2:00 pm): Half day. Later: Absent.
const arrivalOf = (inTime, shiftStart, rules) => {
  const late = minutesOf(inTime) - minutesOf(shiftStart);
  if (late <= Number(rules.graceMinutes || 0)) return 'on_time';
  if (late < Number(rules.shortLeaveUntilMinutes || 0)) return 'short_leave';
  if (late < (Number(rules.halfDayUntilMinutes) || Infinity)) return 'half_day';
  return 'absent';
};
// What the end time means: on time (at or after the shift end), Short leave (a little early), Half day (left at or
// after the half-day time, 1:30 pm), else Absent.
const departureOf = (outTime, shiftEnd, rules, shiftStart = '') => {
  const early = minutesOf(shiftEnd) - minutesOf(outTime);
  if (early <= 0) return 'on_time';
  if (early <= Number(rules.earlyShortLeaveMinutes || 0)) return 'short_leave';
  if (!shiftStart || minutesOf(outTime) - minutesOf(shiftStart) >= Number(rules.halfDayLeaveAfterMinutes || 0)) return 'half_day';
  return 'absent';
};

// Minutes at work (lunch and tea break taken out), at lunch and at the tea break. `now`: the clock now, for a day
// still running. A break without its end runs up to the end of the day (or up to now).
const minutesOfDay = ({ inTime, outTime, lunchOut, lunchIn, teaOut = '', teaIn = '' }, now = '') => {
  if (!inTime) return { work: 0, lunch: 0, tea: 0 };
  const end = outTime || now;
  const closed = (from, to) => (from && to ? Math.max(0, minutesOf(to) - minutesOf(from)) : 0);
  if (!end) return { work: null, lunch: closed(lunchOut, lunchIn), tea: closed(teaOut, teaIn) };
  const pause = (from, to) => (from ? Math.max(0, Math.min(minutesOf(to || end), minutesOf(end)) - minutesOf(from)) : 0);
  const lunch = pause(lunchOut, lunchIn);
  const tea = pause(teaOut, teaIn);
  return { work: Math.max(0, minutesOf(end) - minutesOf(inTime) - lunch - tea), lunch, tea };
};

// The whole day. `shortLeavesUsed` / `halfDaysUsed`: short leaves and half days the person already has earlier this
// month (the first ones of a month are free). `onHalfLeave`: an approved half-day leave today (no penalty then).
// Returns the code (P L H A), the parts, the part of a day's pay that is cut, and the words for people.
const evaluateDay = ({ inTime, outTime = '', lunchOut = '', lunchIn = '', teaOut = '', teaIn = '', shiftStart, shiftEnd, rules, shortLeavesUsed = 0, halfDaysUsed = 0, onHalfLeave = false }) => {
  const arrival = arrivalOf(inTime, shiftStart, rules);
  const departure = outTime ? departureOf(outTime, shiftEnd, rules, shiftStart) : '';
  const { work, lunch, tea } = minutesOfDay({ inTime, outTime, lunchOut, lunchIn, teaOut, teaIn });
  const flags = [];
  const notes = [];
  let code = 'P';
  let shortLeave = 0;
  let cut = 0;
  const at = (base, plus) => clock12(`${String(Math.floor((minutesOf(base) + plus) / 60) % 24).padStart(2, '0')}:${String((minutesOf(base) + plus) % 60).padStart(2, '0')}`);
  const halfDay = (why) => {
    const free = Number(rules.halfDaysFree || 0);
    code = 'H';
    if (halfDaysUsed + 1 > free) { cut = 0.5; notes.push(`Half day: ${why}. Half day number ${halfDaysUsed + 1} this month (${free} free): half a day's pay is cut`); }
    else notes.push(`Half day: ${why}. Free half day ${halfDaysUsed + 1} of ${free} this month`);
  };

  if (!onHalfLeave) {
    const shorts = (arrival === 'short_leave' ? 1 : 0) + (departure === 'short_leave' ? 1 : 0);
    if (arrival === 'absent') { code = 'A'; cut = 1; notes.push(`Absent: started at ${clock12(inTime)}, a half day needs a start before ${at(shiftStart, Number(rules.halfDayUntilMinutes || 0))}`); }
    else if (departure === 'absent') { code = 'A'; cut = 1; notes.push(`Absent: ended at ${clock12(outTime)}, a half day needs work until ${at(shiftStart, Number(rules.halfDayLeaveAfterMinutes || 0))}`); }
    else if (arrival === 'half_day' && departure === 'half_day') { code = 'A'; cut = 1; notes.push(`Absent: started at ${clock12(inTime)} and ended at ${clock12(outTime)} (a half day at both ends)`); }
    else if (arrival === 'half_day') halfDay(`started at ${clock12(inTime)}`);
    else if (departure === 'half_day') halfDay(`ended at ${clock12(outTime)}`);
    else if (shorts === 2) halfDay('came late and left early (two short leaves in one day)');
    else if (shorts === 1) {
      const free = Number(rules.shortLeavesFree || 0);
      const which = arrival === 'short_leave' ? `started at ${clock12(inTime)}` : `ended at ${clock12(outTime)}`;
      code = 'L'; shortLeave = 1;
      if (shortLeavesUsed + 1 > free) { cut = Number(rules.shortLeaveCutDays ?? 0.25); notes.push(`Short leave: ${which}. Short leave number ${shortLeavesUsed + 1} this month (${free} free): ${cutWords(cut)} pay is cut`); }
      else notes.push(`Short leave: ${which}. Free short leave ${shortLeavesUsed + 1} of ${free} this month`);
    }
  }
  if (outTime && work !== null) {
    if (code !== 'A' && work < Number(rules.absentBelowHours || 0) * 60 && !onHalfLeave) { code = 'A'; shortLeave = 0; cut = 1; notes.length = 0; notes.push(`Absent: worked ${span(work)}, less than ${rules.absentBelowHours} hours`); }
    else if (!['H', 'A'].includes(code) && work < Number(rules.fullDayHours || 0) * 60) { flags.push('short_hours'); notes.push(`Short hours: worked ${span(work)} of ${rules.fullDayHours} h`); }
  }
  if (lunch > Number(rules.lunchMinutes || 0) && Number(rules.lunchMinutes) > 0) { flags.push('long_lunch'); notes.push(`Long lunch: ${lunch} min (${rules.lunchMinutes} allowed)`); }
  if (tea > Number(rules.teaMinutes || 0) && Number(rules.teaMinutes) > 0) { flags.push('long_tea'); notes.push(`Long tea break: ${tea} min (${rules.teaMinutes} allowed)`); }
  return { code, arrival, departure, shortLeave, cut, workMinutes: outTime ? work : null, lunchMinutes: lunchOut ? lunch : null, teaMinutes: teaOut ? tea : null, flags, note: notes.join('. ') };
};

// Where the person is right now.
const stateOf = (mark) => {
  if (!mark?.inTime) return 'not_started';
  if (mark.outTime) return 'ended';
  if (mark.lunchOut && !mark.lunchIn) return 'lunch';
  if (mark.teaOut && !mark.teaIn) return 'tea';
  return 'working';
};

// The cut-off clocks of a shift, for showing the rules to people ("Late until 10:30 am").
const cutoffs = (shiftStart, shiftEnd, rules) => {
  const at = (base, plus) => { const m = ((minutesOf(base) + plus) % 1440 + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
  return {
    onTimeUntil: at(shiftStart, Number(rules.graceMinutes || 0)),
    shortLeaveUntil: at(shiftStart, Number(rules.shortLeaveUntilMinutes || 0)),
    halfDayUntil: at(shiftStart, Number(rules.halfDayUntilMinutes || 0)),
    halfDayLeaveFrom: at(shiftStart, Number(rules.halfDayLeaveAfterMinutes || 0)),
    earlyShortLeaveFrom: at(shiftEnd, -Number(rules.earlyShortLeaveMinutes || 0)),
    shiftEnd,
  };
};

module.exports = { ARRIVAL_TEXT, arrivalOf, departureOf, minutesOfDay, evaluateDay, stateOf, cutoffs, clock12, span };
