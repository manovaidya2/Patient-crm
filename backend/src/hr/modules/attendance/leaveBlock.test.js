const test = require('node:test');
const assert = require('node:assert');
const B = require('./leaveBlock');

// Asking for leave closes after the month's casual leave days (asked 2026-12-17). Only the pure parts are tested here;
// the whole flow runs against a scratch database.
const wednesday = (day) => new Date(`${day}T00:00:00Z`).getUTCDay() === 3;

test('days of a leave inside one month, weekly offs left out', () => {
  assert.strictEqual(B.daysInMonth({ from: '2026-12-21', to: '2026-12-24', halfDay: false }, '2026-12', wednesday), 3); // 23rd is a Wednesday
  assert.strictEqual(B.daysInMonth({ from: '2026-12-30', to: '2027-01-02', halfDay: false }, '2026-12', wednesday), 1); // 30th Wed, 31st counts
  assert.strictEqual(B.daysInMonth({ from: '2026-12-30', to: '2027-01-02', halfDay: false }, '2027-01', wednesday), 2);
  assert.strictEqual(B.daysInMonth({ from: '2026-12-18', to: '2026-12-18', halfDay: true }, '2026-12', wednesday), 0.5);
  assert.strictEqual(B.daysInMonth({ from: '2026-11-02', to: '2026-11-03', halfDay: false }, '2026-12', wednesday), 0);
});

test('months a leave touches', () => {
  assert.deepStrictEqual(B.monthsOf('2026-12-30', '2027-01-02'), ['2026-12', '2027-01']);
  assert.deepStrictEqual(B.monthsOf('2026-12-01', '2026-12-31'), ['2026-12']);
  assert.strictEqual(B.nextMonth('2026-12'), '2027-01');
});

test('what is refused', () => {
  const settings = { leaveBlockType: 'CL', holidays: [], weeklyOff: 3, leaveTypes: [] };
  const person = { weeklyOff: null };
  const state = (used, extra = {}) => ({ month: '2026-12', label: 'Dec 2026', limit: 2, type: 'CL', typeName: 'Casual leave', used, blocked: used >= 2, unblocked: null, ...extra });
  const leave = (type, from, to = from) => ({ type, from, to, halfDay: false });
  assert.match(B.refusal({ states: [state(2)], leave: leave('SL', '2026-12-21'), person, settings }), /closed for Dec 2026/);
  assert.match(B.refusal({ states: [state(1)], leave: leave('CL', '2026-12-21', '2026-12-22'), person, settings }), /Only 1 more day/);
  assert.strictEqual(B.refusal({ states: [state(1)], leave: leave('CL', '2026-12-21'), person, settings }), '');
  assert.strictEqual(B.refusal({ states: [state(1)], leave: leave('SL', '2026-12-21', '2026-12-24'), person, settings }), '');
  assert.strictEqual(B.refusal({ states: [state(2, { blocked: false, unblocked: { byName: 'HR' } })], leave: leave('CL', '2026-12-21', '2026-12-24'), person, settings }), '');
  assert.strictEqual(B.refusal({ states: [state(5, { limit: 0, blocked: false })], leave: leave('CL', '2026-12-21'), person, settings }), '');
});

test('a day with nothing marked is Absent from the set day, once it is over', () => {
  const R = require('./rules');
  const settings = { weeklyOff: 3, unmarkedDay: 'absent', absentFrom: '2026-12-10', shortLeavesFree: 1, halfDaysFree: 1 };
  const m = R.monthAttendance({ person: {}, month: '2026-12', marks: new Map(), settings, today: '2026-12-17' });
  // 10th to 16th: 7 days, the 16th is a Wednesday (weekly off) -> 6 Absent. Before the 10th: unmarked. The 17th (today): open.
  assert.strictEqual(m.counts.A, 6);
  assert.strictEqual(m.unmarked, 8); // 1st to 9th less Wednesday the 2nd and 9th = 7, plus today
  assert.strictEqual(R.absentFromDay({ unmarkedDay: 'paid', absentFrom: '2026-12-10' }), '');
});

test('with Absent, days before its start date stay paid', () => {
  const R = require('./rules');
  const m = R.monthAttendance({ person: {}, month: '2026-12', marks: new Map(), settings: { weeklyOff: 3, unmarkedDay: 'absent', absentFrom: '2026-12-10' }, today: '2026-12-17' });
  assert.strictEqual(m.lop, 6); // only the 6 Absent days
});
