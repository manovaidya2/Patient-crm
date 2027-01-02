const { test } = require('node:test');
const assert = require('node:assert/strict');
const { autoEndOf, absentToday, closeTimeOf, isClosed } = require('./dayClose');

// Closing the day by itself (asked 2026-12-21): half an hour after the shift ends a day not ended is ended, and a day
// with no Start day becomes Absent (when HR Settings counts unmarked days as Absent).
const settings = { shiftStart: '10:00', shiftEnd: '19:00', weeklyOff: 3, holidays: [], unmarkedDay: 'absent', absentFrom: '2026-12-01' };

test('the day closes half an hour after each person\'s own shift ends', () => {
  assert.equal(closeTimeOf({}, settings), '19:30');
  assert.equal(closeTimeOf({ shiftEnd: '17:00' }, settings), '17:30');
  assert.equal(closeTimeOf({ shiftEnd: '23:45' }, settings), '23:59', 'never past midnight');
  const person = { shiftEnd: '19:00' };
  assert.equal(isClosed('2026-12-21', { today: '2026-12-21', now: '19:29', person, settings }), false);
  assert.equal(isClosed('2026-12-21', { today: '2026-12-21', now: '19:30', person, settings }), true);
  assert.equal(isClosed('2026-12-20', { today: '2026-12-21', now: '09:00', person, settings }), true, 'an earlier day has closed');
});

test('a day not ended gets the shift end; an open lunch or tea break ends with it', () => {
  assert.deepEqual(autoEndOf({ inTime: '10:02', lunchOut: '14:00', lunchIn: '14:40' }, '19:00'), { outTime: '19:00' });
  assert.deepEqual(autoEndOf({ inTime: '10:02', lunchOut: '14:00', lunchIn: '14:40', teaOut: '17:10' }, '19:00'), { outTime: '19:00', teaIn: '19:00' });
  assert.deepEqual(autoEndOf({ inTime: '10:02', lunchOut: '14:00' }, '19:00'), { outTime: '19:00', lunchIn: '19:00' });
  // Something pressed after the shift end: the day ends a minute after it.
  assert.deepEqual(autoEndOf({ inTime: '10:00', lunchOut: '13:00', lunchIn: '13:40', teaOut: '19:10' }, '19:00'), { outTime: '19:11', teaIn: '19:11' });
  assert.deepEqual(autoEndOf({ inTime: '19:20' }, '19:00'), { outTime: '19:21' });
});

const person = (over = {}) => ({ id: over.id || 'u1', profileId: over.profileId ?? 'p1', name: 'Asha', hasLogin: true, loginActive: true, status: 'active', joiningDate: '2026-01-01', excluded: false, ...over });
const marksOf = (entries) => new Map(entries.map(([profileId, day, code]) => [profileId, new Map([[day, { code }]])]));

test('no Start day by 7:30 pm: Absent, only for people who should have been at work', () => {
  const people = [
    person({ id: 'u1', profileId: 'p1', name: 'Asha' }), // nothing marked -> Absent
    person({ id: 'u2', profileId: 'p2', name: 'Ravi' }), // started -> not Absent
    person({ id: 'u3', profileId: 'p3', name: 'Meena' }), // on leave -> not Absent
    person({ id: 'u4', profileId: '', name: 'New login' }), // no HR record yet, nothing marked -> Absent
    person({ id: 'u5', profileId: 'p5', name: 'Without login', hasLogin: false }), // HR marks them
    person({ id: 'u6', profileId: 'p6', name: 'Login off', loginActive: false }),
    person({ id: 'u7', profileId: 'p7', name: 'Left', status: 'exited', exitDate: '2026-12-10' }),
    person({ id: 'u8', profileId: 'p8', name: 'Joins later', joiningDate: '2026-12-28' }),
    person({ id: 'u9', profileId: 'p9', name: 'Set aside', excluded: true }),
    person({ id: 'u10', profileId: 'p10', name: 'Late shift', shiftEnd: '21:00' }), // closes at 21:30
    person({ id: 'u11', profileId: 'p11', name: 'Own off on Monday', weeklyOff: 1 }),
  ];
  const marks = marksOf([['p2', '2026-12-21', 'P'], ['p3', '2026-12-21', 'V']]);
  const at = (now, extra = {}) => absentToday({ people, marks, settings: { ...settings, ...extra }, today: '2026-12-21', now });
  // 21 Dec 2026 is a Monday.
  let r = at('19:30');
  assert.deepEqual(r.due.map((p) => p.name), ['Asha', 'New login']);
  assert.equal(r.waiting, 1, 'the late shift is still at work');
  r = at('21:30');
  assert.deepEqual(r.due.map((p) => p.name), ['Asha', 'New login', 'Late shift']);
  assert.equal(r.waiting, 0);
  assert.deepEqual(at('19:29').due, [], 'before 7:30 pm nobody');
  // HR Settings decides: unmarked days paid / loss of pay, or Absent only from its date.
  assert.deepEqual(at('20:00', { unmarkedDay: 'unpaid' }).due, []);
  assert.deepEqual(at('20:00', { absentFrom: '2026-12-22' }).due, []);
  // The office's weekly off (Wednesday): only the one whose own weekly off is another day. A holiday: nobody.
  assert.deepEqual(absentToday({ people, marks: new Map(), settings, today: '2026-12-23', now: '20:00' }).due.map((p) => p.name), ['Own off on Monday']);
  assert.deepEqual(absentToday({ people, marks: new Map(), settings: { ...settings, holidays: [{ date: '2026-12-25', name: 'Christmas' }] }, today: '2026-12-25', now: '20:00' }).due, []);
});
