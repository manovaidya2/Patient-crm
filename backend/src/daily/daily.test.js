const test = require('node:test');
const assert = require('node:assert/strict');
const { dayOf, atIst, rangeOf, addDays, weekdayOf, clockOf, isDay, isTime } = require('./time');
const { settingsView, lineOf, unavailableLine, entryAt, lateness, eodOpensAt, totalsOf, eodState, logOf, summaryOf } = require('./rules');

test('clinic days are India days, whatever the server clock', () => {
  assert.equal(dayOf(new Date('2026-12-16T18:29:00Z')), '2026-12-16'); // 23:59 IST
  assert.equal(dayOf(new Date('2026-12-16T18:30:00Z')), '2026-12-17'); // 00:00 IST
  assert.equal(atIst('2026-12-16', '10:30').toISOString(), '2026-12-16T05:00:00.000Z');
  const { from, to } = rangeOf('2026-12-16');
  assert.equal(from.toISOString(), '2026-12-15T18:30:00.000Z');
  assert.equal(to - from, 86400000);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(weekdayOf('2026-12-16'), 3); // a Wednesday
  assert.equal(clockOf(new Date('2026-12-16T05:00:00Z')), '10:30');
  assert.ok(isDay('2026-12-16') && !isDay('16-12-2026') && isTime('19:00') && !isTime('24:00') && !isTime('9:5'));
});

test('settings fall back to 10:30, 14:30, 19:00 and Wednesday closed', () => {
  const s = settingsView(null);
  assert.deepEqual(s.slots.map((x) => x.time), ['10:30', '14:30']);
  assert.deepEqual(s.eod, { time: '19:00', graceMinutes: 30 });
  assert.deepEqual(s.weeklyOff, [3]);
  const custom = settingsView({ slots: [{ key: 'b', label: 'B', time: '15:00' }, { key: 'a', label: 'A', time: '11:00' }], eod: { time: '18:00', graceMinutes: 0 }, weeklyOff: [] });
  assert.deepEqual(custom.slots.map((x) => x.key), ['a', 'b']);
  assert.equal(custom.eod.graceMinutes, 0);
  assert.deepEqual(custom.weeklyOff, []);
});

test('a line counts its records, splits them by tag and keeps the newest', () => {
  const records = Array.from({ length: 165 }, (_, i) => ({ at: new Date(2026, 0, 1, 10, i), title: `P${i}`, tag: i % 3 === 0 ? 'connected' : 'no answer' }));
  const line = lineOf({ key: 'x', label: 'Calls' }, records);
  assert.equal(line.count, 165);
  assert.deepEqual(line.tags, { connected: 55, 'no answer': 110 });
  assert.equal(line.items.length, 150);
  assert.equal(line.more, 15);
  assert.equal(line.items[0].title, 'P164');
  assert.equal(new Set(line.items.map((i) => i.id)).size, 150);
  assert.equal(line.group, 'done');
});

test('a source that cannot be read is "not available", never 0', () => {
  const line = unavailableLine({ key: 'x', label: 'Calls' });
  assert.equal(line.count, null);
  assert.equal(line.unavailable, true);
  assert.equal(totalsOf({ numbers: [line, { group: 'done', count: 3 }, { group: 'due', count: 9 }] }).done, 3);
});

test('a routine entry reads as it was at the report time', () => {
  const entry = { done: true, count: 5, at: new Date('2026-12-16T09:00:00Z'), note: 'n', history: [
    { at: new Date('2026-12-16T04:00:00Z'), done: true, count: 2 },
    { at: new Date('2026-12-16T09:00:00Z'), done: true, count: 5 },
  ] };
  assert.equal(entryAt(entry, new Date('2026-12-16T03:00:00Z')).count, 0);
  assert.equal(entryAt(entry, new Date('2026-12-16T05:00:00Z')).count, 2);
  assert.equal(entryAt(entry, new Date('2026-12-16T10:00:00Z')).count, 5);
  assert.deepEqual(entryAt(null, new Date()), { done: false, count: 0, at: null, note: '' });
});

test('an end-of-day report is late only after the time plus the grace', () => {
  const eod = { time: '19:00', graceMinutes: 30 };
  assert.deepEqual(lateness('2026-12-16', eod, atIst('2026-12-16', '18:10')), { late: false, lateByMinutes: 0 });
  assert.deepEqual(lateness('2026-12-16', eod, atIst('2026-12-16', '19:30')), { late: false, lateByMinutes: 0 });
  assert.deepEqual(lateness('2026-12-16', eod, atIst('2026-12-16', '19:45')), { late: true, lateByMinutes: 15 });
  assert.equal(lateness('2026-12-16', eod, atIst('2026-12-17', '09:30')).lateByMinutes, 14 * 60);
  assert.equal(eodOpensAt('2026-12-16', settingsView(null)).toISOString(), atIst('2026-12-16', '14:30').toISOString());
});

test('where the end-of-day report stands', () => {
  const settings = settingsView(null);
  const day = '2026-12-17';
  assert.equal(eodState({ report: null, day, settings, now: atIst(day, '18:00'), off: false }), 'due');
  assert.equal(eodState({ report: null, day, settings, now: atIst(day, '19:31'), off: false }), 'not_sent');
  assert.equal(eodState({ report: null, day, settings, now: atIst(day, '23:00'), off: true }), 'off');
  assert.equal(eodState({ report: { reviewState: '' }, day, settings, now: atIst(day, '20:00'), off: false }), 'waiting');
  assert.equal(eodState({ report: { reviewState: 'returned' }, day, settings, now: atIst(day, '20:00'), off: false }), 'returned');
  assert.equal(eodState({ report: { reviewState: 'verified' }, day, settings, now: atIst(day, '20:00'), off: true }), 'verified');
});

test('the headline of a report', () => {
  const t = totalsOf({ numbers: [{ group: 'done', count: 4 }, { group: 'done', count: 2 }], routine: [{ kind: 'tick', done: true }, { kind: 'count', count: 0 }, { kind: 'count', count: 3 }], marks: [{ key: 'a' }] });
  assert.deepEqual(t, { done: 6, routineDone: 2, routineTotal: 3, marks: 1 });
});

test('the log joins CRM work, own work, ticks and tasks in order, each phone call once', () => {
  const at = (h) => new Date(Date.UTC(2026, 11, 16, h));
  const body = {
    numbers: [
      lineOf({ key: 'pcc.calls', label: 'Calls', what: 'Call to parent' }, [{ at: at(5), title: 'A', took: 300, phone: 'p1' }]),
      lineOf({ key: 'pcc.sessions', label: 'Sessions', what: 'Session done' }, [{ at: at(6), title: 'A', took: 300, tookInCalls: true, what: 'Follow-up done' }]),
      lineOf({ key: 'phone.calls', label: 'Phone', what: 'Phone call' }, [{ at: at(5), title: 'A', took: 300, phone: 'p1' }, { at: at(7), title: 'B', took: 60, phone: 'p2' }]),
      lineOf({ key: 'md.released', label: 'Released', noLog: true }, [{ at: at(8), title: 'C' }]),
      lineOf({ key: 'pcc.due', label: 'Due', group: 'due' }, [{ at: at(9), title: 'D' }]),
    ],
    work: [{ id: '1', what: 'Bank visit', who: '', note: '', at: at(4), minutes: 30 }],
    routine: [{ item: 'r', label: 'Desk', kind: 'tick', done: true, at: at(3) }, { item: 'x', label: 'Other', kind: 'tick', done: false }],
    tasks: { done: [{ id: 't', title: 'Call X', doneAt: at(10), late: true, byName: 'M' }], open: 2, overdue: 1 },
  };
  assert.deepEqual(logOf(body).map((r) => r.what), ['Desk', 'Bank visit', 'Call to parent', 'Follow-up done', 'Phone call', 'Task done']);
  const s = summaryOf(body, ['pcc.calls']);
  assert.deepEqual({ done: s.done, calls: s.calls, tookSec: s.tookSec, own: s.own, tasksOverdue: s.tasksOverdue }, { done: 2, calls: 1, tookSec: 300 + 60 + 1800, own: 1, tasksOverdue: 1 });
});

test('leave and days before the start are never "not sent"', () => {
  const base = { day: '2026-12-15', settings: settingsView(null), now: new Date('2026-12-16T10:00:00Z'), off: false };
  assert.equal(eodState(base), 'not_sent');
  assert.equal(eodState({ ...base, leave: true }), 'leave');
  assert.equal(eodState({ ...base, before: true }), 'none');
});

test('work entered by hand needs a proof: a file, or real details', () => {
  const { proofProblem } = require('./rules');
  assert.equal(proofProblem({ files: 1 }), '');
  assert.equal(proofProblem({ note: 'Took the July statement', what: 'Went to the bank' }), '');
  assert.match(proofProblem({ note: 'ok', what: 'Went to the bank' }), /Proof is needed/);
  assert.match(proofProblem({ note: ' went to  the Bank ', what: 'Went to the bank' }), /Proof is needed/);
});

test('open and finished work is placed by its India day: today or from before', () => {
  const { groupOf, isOldWork } = require('./rules');
  const day = '2026-12-16';
  assert.equal(groupOf('2026-12-15T18:29:00Z', day), 'before'); // 11:59 pm of the 15th in India
  assert.equal(groupOf('2026-12-15T18:31:00Z', day), 'today');
  assert.equal(groupOf('2026-12-17T05:30:00Z', day), 'later');
  assert.equal(groupOf(null, day), 'nodate');
  assert.equal(isOldWork({ due: '2026-11-21' }, day), true);
  assert.equal(isOldWork({ due: day, came: '2026-12-01T05:00:00Z', wait: 100 }, day), false);
  assert.equal(isOldWork({ came: '2026-12-01T05:00:00Z' }, day), false); // known, but not a delay
});

test('a report on a closed day or a leave day is never late, and never missing', () => {
  const eod = { time: '19:00', graceMinutes: 30 };
  assert.equal(lateness('2026-12-16', eod, '2026-12-16T18:00:00Z', true).late, false);
  assert.equal(lateness('2026-12-16', eod, '2026-12-16T18:00:00Z').late, true);
});

test('a query shows each step and what is still missing', () => {
  const { doctorSteps, enquirySteps, questionsOf } = require('./queries');
  const q = { query: 'Second question', requestedByName: 'Priya', askedAt: '2026-12-10', adviceGivenAt: null, rounds: [{ query: 'First question', askedAt: '2026-12-01', askedByName: 'Priya', adviceGivenAt: '2026-12-02', adviceGivenByName: 'Doctor', sentToPatientAt: '2026-12-03', sentToPatientByName: 'Priya', followUps: [] }] };
  const [first, second] = questionsOf(q);
  assert.deepEqual(doctorSteps(q, first).map((s) => s.what), ['Raised', 'Doctor answered', 'Answer given to the parent', 'Asked the doctor again']);
  assert.deepEqual(doctorSteps(q, second).map((s) => [s.what, Boolean(s.open)]), [['Raised', false], ['Doctor has not answered yet', true]]);
  const e = { status: 'closed', history: [{ action: 'Created and assigned', actorName: 'A', assigneeName: 'B' }, { action: 'Forwarded / escalated', actorName: 'B', assigneeName: 'C' }, { action: 'Resolved', actorName: 'C' }, { action: 'Closed', actorName: 'A' }] };
  assert.deepEqual(enquirySteps(e).map((s) => s.what), ['Raised', 'Given to B', 'Given to C', 'Solved', 'Closed']);
});

test('flags: an old mark is red, and a report is green only when every entry is', () => {
  const { flagOf, allGreen } = require('./rules');
  assert.deepEqual([undefined, { key: 'a', note: 'x' }, { flag: 'green' }, { flag: 'red', back: true }, { flag: 'red', back: true, resentAt: new Date() }].map(flagOf), ['', 'red', 'green', 'red', 'again']);
  assert.equal(allGreen(['a', 'b'], [{ key: 'a', flag: 'green' }]), false);
  assert.equal(allGreen(['a', 'b'], [{ key: 'a', flag: 'green' }, { key: 'b', flag: 'green' }, { key: 'gone', flag: 'red' }]), true);
  assert.equal(allGreen([], []), false);
  assert.equal(totalsOf({ marks: [{ key: 'a', flag: 'green' }, { key: 'b' }, { key: 'c', flag: 'red', resentAt: new Date() }] }).marks, 1);
});

test('sent again: a green flag stays only on an unchanged entry, a sent-back entry waits for a new look', () => {
  const { carryMarks } = require('./rules');
  const now = new Date('2026-12-16T14:00:00Z'); const at = '2026-12-16T05:00:00Z';
  const before = [{ id: 'same', what: 'Call', at: new Date(at) }, { id: 'edited', what: 'Bank', detail: 'old', at }, { id: 'back', what: 'File', at }, { id: 'red', what: 'Desk', at }];
  const after = [{ id: 'same', what: 'Call', at, title: '' }, { id: 'edited', what: 'Bank', detail: 'new', at }, { id: 'red', what: 'Desk', at }];
  const marks = [{ key: 'same', flag: 'green' }, { key: 'edited', flag: 'green' }, { key: 'back', flag: 'red', back: true, note: 'wrong' }, { key: 'red', note: 'old mark' }];
  assert.deepEqual(carryMarks(marks, before, after, now), [{ key: 'same', flag: 'green' }, { key: 'back', flag: 'red', back: true, note: 'wrong', resentAt: now }, { key: 'red', note: 'old mark' }]);
});
