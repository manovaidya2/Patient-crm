const test = require('node:test');
const assert = require('node:assert/strict');
const { ROLES } = require('../constants/roles');
const { lineOf, logOf, offDaysOf, isOffDay, settingsView } = require('./rules');
const { sheetOf, keptSheet, wholeOpen, isPairedWork } = require('./sheet');
const { sheetAt, openAt } = require('./late');

const DAY = '2026-12-22';
const at = (time, day = DAY) => new Date(`${day}T${time}:00+05:30`);
const line = (key, records) => lineOf({ key, label: key }, records, DAY);
const byKey = (sheet) => Object.fromEntries(sheet.rows.map((r) => [r.key, r]));
const pick = (r, ...keys) => keys.map((k) => r[k]);
const care = (code, group) => ({ group, page: '/admin/care-schedule', step: '', key: `${code}-${group}`, title: 'Child', detail: `MV-12 · Phase 1 · ${code} (day 20)`, due: at('15:00', group === 'before' ? '2026-12-19' : DAY) });

// The 10:30 report of a PCC, taken at 12:40 because the server was off at 10:30.
const REPORT = at('10:30'); const TAKEN = at('12:40');
const sessions = [
  { at: at('10:10'), title: 'Aarav', tag: 'follow-up', due: DAY },
  { at: at('11:30'), title: 'Bela', tag: 'follow-up', due: DAY },
  { at: at('12:00'), title: 'Chirag', tag: 'follow-up', due: '2026-12-19' }, // left over from an earlier day
];
const calls = [{ at: at('10:05'), title: 'Aarav', tag: 'connected' }, { at: at('10:20'), title: 'Bela', tag: 'connected' }, { at: at('11:25'), title: 'Bela', tag: 'connected' }];
const upTo = (records, moment) => records.filter((r) => r.at <= moment);
const numbersAt = (moment) => [line('pcc.sessions', upTo(sessions, moment)), line('pcc.calls', upTo(calls, moment))];
const open = { total: 3, today: 2, before: 1, nodate: 0, unlisted: 0, unread: [], list: [care('FU-02', 'today'), care('FU-03', 'today'), care('FU-01', 'before')] };
const routine = [{ kind: 'tick', done: true }, { kind: 'tick', done: false }];
const role = ROLES.ASSISTANT_DOCTOR;

test('a report taken late: "to do" as it is known now, "done" as it was at the report time', () => {
  const now = sheetOf({ role, day: DAY, numbers: numbersAt(TAKEN), pending: open, routine });
  const then = sheetOf({ role, day: DAY, numbers: numbersAt(REPORT), pending: null, routine });
  assert.deepEqual(pick(byKey(now).fu, 'todo', 'done', 'left', 'oldDone', 'oldLeft'), [4, 2, 2, 1, 1]);
  assert.deepEqual(pick(byKey(then).fu, 'todo', 'done', 'oldDone'), [null, 1, 0]);
  const sheet = sheetAt(now, then, TAKEN);
  const r = byKey(sheet);
  // 4 follow-ups of today: 1 was done by 10:30, so 3 were still to do then. The old one done at 12:00 was still left.
  assert.deepEqual(pick(r.fu, 'todo', 'done', 'left', 'pct', 'oldDone', 'oldLeft'), [4, 1, 3, 25, 0, 2]);
  assert.deepEqual(pick(r['line.pcc.calls'], 'todo', 'done'), [null, 2], 'calls are only counted: the ones made by the report time');
  assert.deepEqual(pick(r.routine, 'todo', 'done', 'left'), [2, 1, 1]);
  assert.deepEqual(sheet.total, { todo: 6, done: 2, left: 4, pct: 33, oldDone: 0, oldLeft: 2, other: 2 });
  assert.deepEqual([sheet.pendingKnown, sheet.lateAt], [true, TAKEN]);
  // Nothing was done by the report time: the whole of today's work is still to do, never an empty sheet.
  const morning = sheetAt(now, sheetOf({ role, day: DAY, numbers: numbersAt(at('09:00')), pending: null, routine: [] }), TAKEN);
  assert.deepEqual(pick(byKey(morning).fu, 'todo', 'done', 'left', 'oldLeft'), [4, 0, 4, 2]);
  assert.equal(byKey(morning)['line.pcc.calls'], undefined);
});

test('a report taken late: work done since the report time is named with the work to do', () => {
  const log = logOf({ numbers: numbersAt(TAKEN) });
  const pending = openAt({ kept: open, log, role, asOf: REPORT, day: DAY, takenAt: TAKEN });
  assert.deepEqual(pick(pending, 'total', 'today', 'before', 'overdue', 'late'), [5, 3, 2, 2, TAKEN]);
  const added = pending.list.filter((i) => i.doneAt);
  assert.deepEqual(added.map((i) => [i.title, i.group, i.doneAt]), [['Chirag', 'before', at('12:00')], ['Bela', 'today', at('11:30')]], 'oldest first; a call is not work that was "to do"');
  assert.equal(pending.list.length, 5);
  assert.equal(open.list.length, 3, 'the open work that was read is not changed');
  // Its sheet is kept as it was made: it cannot be made again from this list.
  assert.equal(wholeOpen(pending), false);
  const kept = { rows: [], total: { todo: 4 }, pendingKnown: true, rules: 0 };
  assert.equal(keptSheet({ role, day: DAY, numbers: numbersAt(REPORT), pending, sheet: kept }).total.todo, 4);
});

test('work the CRM lists while it is open is told apart from work that is only counted', () => {
  assert.equal(isPairedWork(role, { key: 'pcc.sessions', tag: 'follow-up' }), true);
  assert.equal(isPairedWork(role, { key: 'pcc.calls', tag: 'connected' }), false);
  assert.equal(isPairedWork(role, { key: 'enq.work', what: 'Enquiry solved' }), true);
  assert.equal(isPairedWork(role, { key: 'enq.work', what: 'Enquiry update written' }), false);
  assert.equal(isPairedWork(ROLES.IN_TRANSIT, { key: 'it.dispatched', tag: 'pickup' }), true);
});

test('weekly off: a person\'s own day where HR has set one, else the closed days of the setup', () => {
  const settings = settingsView(null); // closed on Wednesday
  const wednesday = '2026-12-23'; const monday = '2026-12-21';
  assert.deepEqual(offDaysOf(settings, undefined), [3]);
  assert.deepEqual(offDaysOf(settings, null), [3]);
  assert.deepEqual(offDaysOf(settings, 1), [1]);
  assert.deepEqual(offDaysOf(settings, 0), [0], 'Sunday is a day too');
  assert.deepEqual(offDaysOf(settings, 9), [3]);
  // Own off on Monday: works on the clinic's closed Wednesday, and is off on Monday.
  assert.deepEqual([isOffDay(wednesday, offDaysOf(settings, 1)), isOffDay(monday, offDaysOf(settings, 1))], [false, true]);
  assert.deepEqual([isOffDay(wednesday, offDaysOf(settings, undefined)), isOffDay(monday, offDaysOf(settings, undefined))], [true, false]);
});
