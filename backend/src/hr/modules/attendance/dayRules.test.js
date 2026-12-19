const test = require('node:test');
const assert = require('node:assert/strict');
const { arrivalOf, departureOf, minutesOfDay, evaluateDay, stateOf, cutoffs } = require('./dayRules');

// The clinic's rules (asked 2026-12-14), shift 10:00 to 19:00: on time by 10:10; short leave before 12:00; half day
// from 12:00 and before 2:00 pm; a half day by leaving early needs work until 1:30 pm; one short leave and one half
// day a month are free; after that a short leave cuts a quarter of a day and a half day cuts half a day.
const rules = { graceMinutes: 10, shortLeaveUntilMinutes: 120, halfDayUntilMinutes: 240, halfDayLeaveAfterMinutes: 210, earlyShortLeaveMinutes: 120, shortLeavesFree: 1, halfDaysFree: 1, shortLeaveCutDays: 0.25, lunchMinutes: 45, fullDayHours: 8, absentBelowHours: 3 };
const day = (over) => evaluateDay({ inTime: '10:00', outTime: '19:00', lunchOut: '13:30', lunchIn: '14:10', shiftStart: '10:00', shiftEnd: '19:00', rules, ...over });

test('arrival: on time, short leave before 12, half day from 12 and before 2 pm, then absent', () => {
  assert.equal(arrivalOf('09:40', '10:00', rules), 'on_time');
  assert.equal(arrivalOf('10:10', '10:00', rules), 'on_time');
  assert.equal(arrivalOf('10:11', '10:00', rules), 'short_leave');
  assert.equal(arrivalOf('11:59', '10:00', rules), 'short_leave');
  assert.equal(arrivalOf('12:00', '10:00', rules), 'half_day', '12:00 itself is already a half day');
  assert.equal(arrivalOf('13:59', '10:00', rules), 'half_day');
  assert.equal(arrivalOf('14:00', '10:00', rules), 'absent');
});

test('departure: full, short leave, half day from 1:30 pm, absent before it', () => {
  assert.equal(departureOf('19:00', '19:00', rules, '10:00'), 'on_time');
  assert.equal(departureOf('19:40', '19:00', rules, '10:00'), 'on_time');
  assert.equal(departureOf('18:59', '19:00', rules, '10:00'), 'short_leave');
  assert.equal(departureOf('17:00', '19:00', rules, '10:00'), 'short_leave');
  assert.equal(departureOf('16:59', '19:00', rules, '10:00'), 'half_day');
  assert.equal(departureOf('13:30', '19:00', rules, '10:00'), 'half_day');
  assert.equal(departureOf('13:29', '19:00', rules, '10:00'), 'absent');
});

test('lunch stops the working clock', () => {
  assert.deepEqual(minutesOfDay({ inTime: '10:00', outTime: '19:00', lunchOut: '13:30', lunchIn: '14:10' }), { work: 500, lunch: 40, tea: 0 });
  assert.deepEqual(minutesOfDay({ inTime: '10:00', outTime: '19:00' }), { work: 540, lunch: 0, tea: 0 });
  // Still at lunch at 13:50: 20 minutes of lunch so far, 210 worked.
  assert.deepEqual(minutesOfDay({ inTime: '10:00', lunchOut: '13:30' }, '13:50'), { work: 210, lunch: 20, tea: 0 });
  // Ended while at lunch: the lunch ends with the day.
  assert.deepEqual(minutesOfDay({ inTime: '10:00', outTime: '14:00', lunchOut: '13:30' }), { work: 210, lunch: 30, tea: 0 });
});

test('a normal day is Present', () => {
  const d = day();
  assert.equal(d.code, 'P');
  assert.equal(d.workMinutes, 500);
  assert.equal(d.lunchMinutes, 40);
  assert.deepEqual(d.flags, []);
});

test('the first short leave of a month is free', () => {
  const d = day({ inTime: '11:00' });
  assert.equal(d.code, 'L');
  assert.equal(d.shortLeave, 1);
  assert.equal(d.cut, 0);
  assert.match(d.note, /Free short leave 1 of 1/);
});

test('a short leave after the free one stays a short leave and cuts a quarter of a day', () => {
  const d = day({ inTime: '11:00', shortLeavesUsed: 1 });
  assert.equal(d.code, 'L');
  assert.equal(d.shortLeave, 1);
  assert.equal(d.cut, 0.25);
  assert.match(d.note, /Short leave number 2 this month \(1 free\): a quarter day's pay is cut/);
});

test('half day: from 12:00, left early after 1:30 pm, or late and early on one day', () => {
  assert.equal(day({ inTime: '12:00' }).code, 'H');
  assert.equal(day({ inTime: '13:30', lunchOut: '', lunchIn: '' }).code, 'H');
  assert.equal(day({ outTime: '16:30' }).code, 'H');
  assert.equal(day({ outTime: '13:40', lunchOut: '', lunchIn: '' }).code, 'H');
  assert.equal(day({ inTime: '11:00', outTime: '18:00' }).code, 'H');
  assert.equal(day({ outTime: '18:00' }).shortLeave, 1);
  // The first half day of a month is free; the next one cuts half a day.
  assert.equal(day({ inTime: '12:30' }).cut, 0);
  assert.match(day({ inTime: '12:30' }).note, /Free half day 1 of 1/);
  const second = day({ inTime: '12:30', halfDaysUsed: 1 });
  assert.equal(second.cut, 0.5);
  assert.match(second.note, /Half day number 2 this month \(1 free\): half a day's pay is cut/);
});

test('absent: start at 2 pm or later, end before 1:30 pm, or a half day at both ends', () => {
  const late = day({ inTime: '14:00', lunchOut: '', lunchIn: '' });
  assert.equal(late.code, 'A');
  assert.match(late.note, /a half day needs a start before 2:00 pm/);
  const early = day({ outTime: '13:00', lunchOut: '', lunchIn: '' });
  assert.equal(early.code, 'A');
  assert.match(early.note, /a half day needs work until 1:30 pm/);
  assert.equal(day({ inTime: '12:30', outTime: '16:30', lunchOut: '', lunchIn: '' }).code, 'A');
  // Already seen at the start, before the day ends.
  assert.equal(evaluateDay({ inTime: '14:10', shiftStart: '10:00', shiftEnd: '19:00', rules }).code, 'A');
});

test('too few hours is Absent; a long lunch and short hours are flagged', () => {
  assert.equal(day({ inTime: '11:00', outTime: '13:50', lunchOut: '', lunchIn: '' }).code, 'A', 'under 3 hours of work');
  const long = day({ lunchOut: '13:00', lunchIn: '14:30' });
  assert.ok(long.flags.includes('long_lunch'));
  assert.ok(long.flags.includes('short_hours'));
  assert.equal(long.code, 'P');
  assert.equal(day({ outTime: '18:00' }).code, 'L');
});

test('an approved half-day leave takes the penalty away', () => {
  const d = day({ inTime: '14:00', lunchOut: '', lunchIn: '', onHalfLeave: true });
  assert.equal(d.code, 'P');
});

test('before the end of the day only the arrival is judged', () => {
  const d = evaluateDay({ inTime: '10:05', shiftStart: '10:00', shiftEnd: '19:00', rules });
  assert.equal(d.code, 'P');
  assert.equal(d.departure, '');
  assert.equal(d.workMinutes, null);
});

test('state and cut-off clocks', () => {
  assert.equal(stateOf(null), 'not_started');
  assert.equal(stateOf({ inTime: '10:00' }), 'working');
  assert.equal(stateOf({ inTime: '10:00', lunchOut: '13:00' }), 'lunch');
  assert.equal(stateOf({ inTime: '10:00', lunchOut: '13:00', lunchIn: '13:40' }), 'working');
  assert.equal(stateOf({ inTime: '10:00', outTime: '19:00' }), 'ended');
  assert.deepEqual(cutoffs('10:00', '19:00', rules), { onTimeUntil: '10:10', shortLeaveUntil: '12:00', halfDayUntil: '14:00', halfDayLeaveFrom: '13:30', earlyShortLeaveFrom: '17:00', shiftEnd: '19:00' });
  // Own shift 09:00-18:00: the same rules move with it.
  assert.equal(cutoffs('09:00', '18:00', rules).shortLeaveUntil, '11:00');
});

// Tea break (asked 2026-12-19): one a day after the lunch; the working clock stops in it like in the lunch.
test('tea break: taken out of the working time, flagged when longer than allowed, and a state of its own', () => {
  const tea = { ...rules, teaMinutes: 15 };
  const base = { inTime: '10:00', outTime: '19:00', lunchOut: '13:30', lunchIn: '14:15', shiftStart: '10:00', shiftEnd: '19:00', rules: tea };
  assert.deepEqual(minutesOfDay({ ...base, teaOut: '16:30', teaIn: '16:45' }), { work: 480, lunch: 45, tea: 15 });
  const full = evaluateDay({ ...base, teaOut: '16:30', teaIn: '16:45' });
  assert.equal(full.workMinutes, 480);
  assert.equal(full.teaMinutes, 15);
  assert.deepEqual(full.flags, [], 'lunch 45 + tea 15 in a 9 hour shift is exactly 8 hours');
  const long = evaluateDay({ ...base, teaOut: '16:30', teaIn: '16:55' });
  assert.ok(long.flags.includes('long_tea'));
  assert.ok(long.flags.includes('short_hours'), 'the extra tea minutes take the day under 8 hours');
  assert.match(long.note, /Long tea break: 25 min \(15 allowed\)/);
  assert.equal(evaluateDay(base).teaMinutes, null, 'no tea break taken');
  // A day still running: on the tea break now, and ended while on it.
  assert.equal(stateOf({ inTime: '10:00', lunchOut: '13:30', lunchIn: '14:15', teaOut: '16:30' }), 'tea');
  assert.equal(stateOf({ inTime: '10:00', lunchOut: '13:30', lunchIn: '14:15', teaOut: '16:30', teaIn: '16:45' }), 'working');
  assert.deepEqual(minutesOfDay({ inTime: '10:00', lunchOut: '13:30', lunchIn: '14:15', teaOut: '16:30' }, '16:40'), { work: 345, lunch: 45, tea: 10 });
  assert.deepEqual(minutesOfDay({ inTime: '10:00', lunchOut: '13:30', lunchIn: '14:15' }), { work: null, lunch: 45, tea: 0 });
});
