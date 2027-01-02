const test = require('node:test');
const assert = require('node:assert/strict');
const { clockNow, planStart, planEnd, workedText } = require('./selfRules');

test('the clock is the clinic time (India), HH:MM', () => {
  assert.equal(clockNow(new Date('2026-12-10T04:35:00Z')), '10:05');
  assert.equal(clockNow(new Date('2026-12-10T18:40:00Z')), '00:10');
});

test('start: on time, late, worked off day', () => {
  assert.deepEqual(planStart({ mark: null, inTime: '10:09', shiftStart: '10:00', graceMinutes: 10 }), { code: 'P', note: '' });
  assert.equal(planStart({ mark: null, inTime: '10:11', shiftStart: '10:00', graceMinutes: 10 }).code, 'L');
  assert.equal(planStart({ mark: null, inTime: '10:00', shiftStart: '10:00', graceMinutes: 0, offToday: 'W' }).note, 'Worked on the weekly off');
});

test('start: refused twice, on full leave or when marked absent; half-day leave allowed', () => {
  assert.match(planStart({ mark: { inTime: '09:58' }, inTime: '10:30', shiftStart: '10:00', graceMinutes: 10 }).error, /already started/);
  assert.match(planStart({ mark: { code: 'V' }, inTime: '10:00', shiftStart: '10:00', graceMinutes: 10 }).error, /on leave/);
  assert.match(planStart({ mark: { code: 'A' }, inTime: '10:00', shiftStart: '10:00', graceMinutes: 10 }).error, /absent/);
  assert.equal(planStart({ mark: { code: 'V', half: true }, inTime: '14:00', shiftStart: '10:00', graceMinutes: 10 }).error, undefined);
});

test('end: needs a start, once, after the start', () => {
  assert.match(planEnd({ mark: null, outTime: '19:00' }).error, /Start your day first/);
  assert.match(planEnd({ mark: { inTime: '10:00', outTime: '19:00' }, outTime: '19:05' }).error, /already ended/);
  assert.match(planEnd({ mark: { inTime: '10:00' }, outTime: '10:00' }).error, /only after/);
  assert.deepEqual(planEnd({ mark: { inTime: '10:00' }, outTime: '19:02' }), {});
  assert.equal(workedText('10:00', '19:02'), '9 h 02 min');
});
