const test = require('node:test');
const assert = require('node:assert/strict');
const { ROLES } = require('../constants/roles');
const { STAGES } = require('../utils/medicineJobFlow');
const { lineOf, totalsOf } = require('./rules');
const { sheetOf, keptSheet, wholeOpen, SHEET_RULES, stepOf, codeOf } = require('./sheet');

const DAY = '2026-12-18';
const at = (time, day = DAY) => new Date(`${day}T${time}:00+05:30`);
const line = (key, records, extra = {}) => lineOf({ key, label: key, ...extra }, records, DAY);
const done = (tag, due = DAY, extra = {}) => ({ at: at('11:00'), title: 'P', tag, due, ...extra });
const open = (page, group, extra = {}) => ({ group, page, step: '', detail: '', ...extra });
const byKey = (sheet) => Object.fromEntries(sheet.rows.map((r) => [r.key, r]));
const pick = (r, ...keys) => keys.map((k) => r[k]);
const finalStage = STAGES.find((s) => s.key === 'final');

test('a PCC day: every kind of work with to do, done, left and percent; old work counted apart', () => {
  const numbers = [
    line('pcc.due', [done('done'), done('not done yet')], { group: 'due' }),
    line('pcc.sessions', [done('follow-up'), done('follow-up'), done('follow-up'), done('follow-up', '2026-12-17'), done('family session')]),
    line('pcc.calls', Array.from({ length: 6 }, () => done('connected'))),
    line('pcc.finalCheck', [done('passed', ''), done('sent back (hold)', '')]),
    line('enq.work', [{ at: at('12:00'), title: 'E1', what: 'Enquiry solved' }, { at: at('12:05'), title: 'E2', what: 'Enquiry update written' }, { at: at('12:06'), title: 'E2', what: 'Enquiry update written' }]),
    line('md.released', [done('')], { noLog: true }),
  ];
  const care = (code, group) => open('/admin/care-schedule', group, { detail: `MV-12 · Phase 1 · ${code} (day 20) · Due today` });
  const pending = {
    list: [care('FU-02', 'today'), care('FU-03', 'today'), care('FU-01', 'before'), care('FU-01', 'before'), care('FU-01', 'before'), care('FS-01', 'today'), open('/admin/care-schedule', 'today', { detail: 'no code here' }),
      open('/admin/medicine-jobs', 'today', { step: `${finalStage.n}. ${finalStage.label}` }), open('/admin/enquiries', 'before'), open('/admin/stocks', 'nodate'), open('/admin/stocks', 'nodate')],
    more: [{ page: '/admin/care-schedule', step: '', stepKey: '', n: 4 }],
  };
  const tasks = { done: [{ id: 't1', dueAt: at('17:00') }], openList: [{ dueAt: at('18:00') }, { dueAt: at('18:00', '2026-12-17') }, { dueAt: at('18:00', '2026-12-19') }] };
  const routine = [{ kind: 'tick', done: true }, { kind: 'count', count: 2 }, { kind: 'tick', done: false }];
  const sheet = sheetOf({ role: ROLES.ASSISTANT_DOCTOR, day: DAY, numbers, pending, routine, tasks, work: [{}, {}] });
  const r = byKey(sheet);
  const cols = ['todo', 'done', 'left', 'pct', 'oldDone', 'oldLeft'];
  assert.deepEqual(pick(r.fu, 'label', ...cols), ['Follow-ups', 5, 3, 2, 60, 1, 3]);
  assert.deepEqual(pick(r.fs, ...cols), [2, 1, 1, 50, 0, 0]);
  assert.deepEqual(pick(r.care, 'label', ...cols), ['Other care sessions', 5, 0, 5, 0, 0, 0], 'a session without a known kind, and the ones only counted');
  assert.deepEqual(pick(r['job.final'], 'label', ...cols), [finalStage.label, 3, 2, 1, 67, 0, 0]);
  assert.deepEqual(pick(r.enquiries, ...cols), [1, 1, 0, 100, 0, 1]);
  // Work that is only counted when done: its own row, no "of how many".
  assert.deepEqual(pick(r['line.pcc.calls'], 'tracked', ...cols), [false, null, 6, null, null, 0, null]);
  assert.deepEqual(pick(r['line.enq.work'], 'label', 'done'), ['Other enquiry updates', 2]);
  // A page of open work no row asks for: its own row, named by the page.
  assert.deepEqual(pick(r['open./admin/stocks|'], 'page', 'label', ...cols), ['/admin/stocks', '', 2, 0, 2, 0, 0, 0]);
  assert.deepEqual(pick(r.routine, ...cols), [3, 2, 1, 67, 0, 0]);
  assert.deepEqual(pick(r.tasks, ...cols), [2, 1, 1, 50, 0, 1], 'a task due on a later day is not today\'s work');
  assert.deepEqual(pick(r.extra, 'tracked', 'done'), [false, 2]);
  assert.equal(r['line.pcc.due'], undefined);
  assert.equal(r['line.md.released'], undefined);
  assert.deepEqual(sheet.total, { todo: 23, done: 10, left: 13, pct: 43, oldDone: 1, oldLeft: 5, other: 10 });
  assert.equal(sheet.pendingKnown, true);
  // The sheet and the report agree: nothing done is counted twice or lost, and every open item is on one row.
  const crm = sheet.rows.filter((x) => !['routine', 'tasks', 'extra'].includes(x.key));
  assert.equal(crm.reduce((n, x) => n + x.done + x.oldDone, 0), totalsOf({ numbers }).done);
  assert.equal(crm.reduce((n, x) => n + (x.left || 0) + (x.oldLeft || 0), 0), pending.list.length + 4);
});

test('a report without its open work: what was done is still counted, "of how many" is not said', () => {
  const sheet = sheetOf({ role: ROLES.ASSISTANT_DOCTOR, day: DAY, numbers: [line('pcc.sessions', [done('follow-up'), done('follow-up', '2026-12-10')])], pending: null });
  assert.deepEqual(pick(byKey(sheet).fu, 'tracked', 'todo', 'done', 'left', 'pct', 'oldDone', 'oldLeft'), [true, null, 1, null, null, 1, null]);
  assert.deepEqual([sheet.pendingKnown, sheet.total.todo, sheet.total.pct], [false, 0, null]);
  assert.deepEqual([sheet.total.other, sheet.total.oldDone], [1, 1], 'what was done is in the total of the work that is only counted');
  assert.deepEqual(sheetOf({ role: ROLES.SALES_TEAM, day: DAY }).rows, []);
});

test('a kept sheet stays while the rules are the same, and is made again from the report when they changed', () => {
  const numbers = [line('pcc.sessions', [done('follow-up')])];
  const whole = { today: 1, before: 0, nodate: 0, unlisted: 0, list: [open('/admin/followups', 'today')] };
  const cut = { ...whole, today: 150 }; // more was open than the report lists by name
  const report = { role: ROLES.ASSISTANT_DOCTOR, day: DAY, numbers, pending: whole };
  const now = sheetOf({ role: ROLES.ASSISTANT_DOCTOR, day: DAY, numbers, pending: whole });
  assert.deepEqual([now.rules, now.total.todo, now.total.done], [SHEET_RULES, 2, 1]);
  assert.equal(keptSheet({ ...report, sheet: now }), now, 'kept as it is');
  const old = { rows: [], total: { todo: 0, done: 0 }, pendingKnown: true };
  assert.deepEqual(keptSheet({ ...report, sheet: old }), now, 'older rules: made again');
  assert.deepEqual(keptSheet({ ...report, sheet: null }), now, 'a report from before the sheet was kept');
  assert.deepEqual(keptSheet({ ...report, pending: cut, sheet: old }), { ...old, rules: SHEET_RULES }, 'cannot be made again, so it stays');
  assert.equal(keptSheet({ ...report, pending: cut, sheet: null }).pendingKnown, false, 'a cut list is not taken for the whole of the open work');
  assert.deepEqual([wholeOpen(null), wholeOpen({ list: [], today: 0, before: 0, nodate: 0, unlisted: 3 })], [false, false]);
});

test('a report kept before the kinds were stored is counted from its listed records', () => {
  const old = { key: 'pcc.sessions', label: 'Sessions', group: 'done', count: 5, tags: {}, items: [done('follow-up'), done('follow-up', '2026-12-01'), done('family session')], more: 2 };
  const r = byKey(sheetOf({ role: ROLES.ASSISTANT_DOCTOR, day: DAY, numbers: [old], pending: { list: [] } }));
  assert.deepEqual(pick(r.fu, 'done', 'oldDone', 'todo'), [1, 1, 1]);
  assert.deepEqual(pick(r.care, 'done'), [2], 'the records that are not listed any more');
  const unavailable = sheetOf({ role: ROLES.ASSISTANT_DOCTOR, day: DAY, numbers: [{ key: 'pcc.calls', label: 'Calls to parents', group: 'done', unavailable: true, count: null }], pending: { list: [] } });
  assert.deepEqual([unavailable.rows.length, unavailable.unavailable], [0, ['Calls to parents']]);
});

test('In Transit and the Medicine Department: dispatch by pickup or courier, fulfilment step by step', () => {
  const transit = byKey(sheetOf({
    role: ROLES.IN_TRANSIT, day: DAY,
    numbers: [line('it.dispatched', [done('pickup', ''), done('courier', ''), done('porter', '')]), line('it.poDetails', [done('', '')]), line('it.medicineRequested', [done('', '')]), line('it.payments', [done('', '')])],
    pending: { list: [open('/admin/courier', 'today'), open('/admin/self-pickup-schedule', 'before'), open('/admin/purchase-orders', 'before'), open('/admin/payments', 'today'), open('/admin/patient-approvals', 'today'), open('/admin/medicine-jobs', 'today', { step: 'Request medicine release', stepKey: 'release-transit' })] },
  }));
  assert.deepEqual(pick(transit.courier, 'todo', 'done', 'left'), [3, 2, 1]);
  assert.deepEqual(pick(transit.pickup, 'todo', 'done', 'oldLeft'), [1, 1, 1]);
  assert.deepEqual(pick(transit.po, 'label', 'done', 'oldLeft'), ['Purchase order steps', 2, 1]);
  assert.deepEqual(pick(transit.payments, 'todo', 'done', 'left'), [2, 0, 2]);
  assert.deepEqual(pick(transit.release, 'todo', 'left'), [1, 1]);
  assert.deepEqual(pick(transit['line.it.payments'], 'tracked', 'done'), [false, 1]);

  const prepare = STAGES.findIndex((s) => s.key === 'prepare'); const stage = STAGES[prepare];
  const medicine = byKey(sheetOf({
    role: ROLES.MEDICINE_DEPARTMENT, day: DAY,
    numbers: [line('md.steps', [done(stage.label, ''), done(stage.label, ''), done('An old step', '')])],
    pending: { list: [open('/admin/medicine-jobs', 'today', { step: `${stage.n}. ${stage.label}`, stepKey: `stage-${prepare}` }), open('/admin/medicine-requests', 'before', { step: 'Prepare the medicine (being made)', stepKey: 'in_process' }), open('/admin/medicine-jobs', 'today', { step: 'On hold — question to answer', stepKey: 'hold' })] },
  }));
  assert.deepEqual(pick(medicine['job.prepare'], 'label', 'todo', 'done', 'left', 'pct', 'oldLeft'), [stage.label, 3, 2, 1, 67, 1]);
  assert.deepEqual(pick(medicine['job.hold'], 'todo', 'left'), [1, 1]);
  assert.deepEqual(pick(medicine['line.md.steps'], 'label', 'done'), ['Other medicine steps', 1]);
});

test('the step and the kind of an open item are read from what a report keeps', () => {
  assert.equal(stepOf({ step: 'Receive the medicine box' }), 'box');
  assert.equal(stepOf({ step: 'x', stepKey: 'hold' }), 'hold');
  assert.equal(stepOf({ step: `${STAGES[0].n}. ${STAGES[0].label}` }), 'stage-0');
  assert.equal(stepOf({}), '');
  assert.equal(codeOf({ detail: 'MV-7 · Phase 2 · FCF-03 (day 3) · Overdue · 2 days late' }), 'FCF');
  assert.equal(codeOf({ detail: 'MV-7 · QF-01 (day 0)' }), 'QF');
  assert.equal(codeOf({ detail: 'nothing' }), '');
});
