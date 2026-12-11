const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('./rules');
const L = require('./library');
const { readTask } = require('./controllers/myDay');
const { readKra, readKpi } = require('./controllers/scorecard');

const settings = { shiftStart: '10:00', shiftEnd: '19:00', weeklyOff: 3, holidays: [{ date: '2026-12-25', name: 'Christmas' }] };

test('libraries: duty list, tasks, areas and KRAs as in the sample', () => {
  const staff = L.TASK_LIBRARY.filter((t) => t.forLevel === 'staff');
  assert.equal(staff.filter((t) => t.key.startsWith('hd') && !t.key.startsWith('hdw')).length, 33, '33 daily duties');
  assert.equal(staff.filter((t) => t.key.startsWith('hdw')).length, 4);
  assert.ok(staff.filter((t) => t.auto).every((t) => t.proof === 'none'), 'system tasks never ask for proof');
  assert.equal(new Set(L.TASK_LIBRARY.map((t) => t.key)).size, L.TASK_LIBRARY.length, 'keys are unique');
  assert.equal(L.ROUND_AREAS.length, 11);
  for (const level of ['staff', 'admin']) assert.equal(L.KRA_LIBRARY.filter((k) => k.level === level).reduce((a, k) => a + k.weight, 0), 100);
  assert.ok(L.KRA_LIBRARY.flatMap((k) => k.kpis).every((kpi) => L.KPI_SOURCES[kpi.source]), 'every seeded KPI has a source');
});

test('periods: weeks start Monday, ranges stop today', () => {
  assert.equal(R.mondayOf('2026-12-10'), '2026-12-07');
  assert.equal(R.periodKey('w', '2026-12-13'), 'W2026-12-07');
  assert.equal(R.periodKey('m', '2026-12-10'), '2026-12');
  assert.deepEqual(R.periodRange('this_week', '2026-12-10'), { key: 'this_week', label: 'This week', from: '2026-12-07', to: '2026-12-10', days: 4 });
  assert.equal(R.periodRange('last_month', '2026-12-10').from, '2026-11-01');
  assert.equal(R.periodRange('last_month', '2026-12-10').to, '2026-11-30');
  assert.equal(R.periodRange('nonsense', '2026-12-10').key, 'this_month');
  assert.equal(R.previousRange(R.periodRange('last_90', '2026-12-10'), '2026-12-10').to, R.periodRange('last_90', '2026-12-10').from.replace(/\d\d$/, (d) => String(d - 1).padStart(2, '0')));
  assert.equal(R.isWorkingDay('2026-12-09', settings), false, 'Wednesday off');
  assert.equal(R.isWorkingDay('2026-12-25', settings), false, 'holiday');
  assert.equal(R.isWorkingDay('2026-12-10', settings), true);
});

test('proof of work', () => {
  assert.equal(R.checkProof('number', '0').error, 'Enter a number above zero');
  assert.equal(R.checkProof('number', '12').value, '12');
  assert.match(R.checkProof('link', 'naukri.com/x').error, /http/);
  assert.ok(R.checkProof('link', 'https://naukri.com/job/1').value);
  assert.match(R.checkProof('note', 'too short').error, /20 characters/);
  assert.match(R.checkProof('keywords', 'a, b').error, /at least 3/);
  assert.ok(R.checkProof('keywords', 'a, b, c').value);
  assert.match(R.checkProof('file', '', false).error, /Upload/);
  assert.equal(R.checkProof('file', '', true).error, undefined);
  assert.equal(R.checkProof('none', '').error, undefined);
});

test('spot checks: bursts and a random share', () => {
  assert.match(R.spotCheckReason({ recentTicks: 4, random: 0.99 }), /within 3 minutes/);
  assert.equal(R.spotCheckReason({ recentTicks: 3, random: 0.5, verifyPct: 20 }), '');
  assert.equal(R.spotCheckReason({ recentTicks: 0, random: 0.1, verifyPct: 20 }), 'Random spot check');
  assert.equal(R.spotCheckReason({ recentTicks: 0, random: 0, verifyPct: 0 }), '');
});

test('floor rounds: 18 slots, a window of 10 minutes before to 20 after', () => {
  const slots = R.roundSlots(settings);
  assert.equal(slots.length, 18);
  assert.equal(R.clockText(slots[17]), '18:30');
  const states = R.slotStates(slots.slice(0, 4), [595, 655], 690); // rounds at 9:55 and 10:55; now 11:30
  assert.deepEqual(states.map((s) => s.state), ['done', 'missed', 'done', 'due']);
  assert.deepEqual(R.slotStates([600, 630], [], 580).map((s) => s.state), ['later', 'later']);
  assert.deepEqual(R.slotStates([600], []).map((s) => s.state), ['missed'], 'a past day');
  assert.equal(R.roundsTarget(18), 17);
});

test('surprise checks: four a day inside their windows, stable for the day', () => {
  const times = R.pingTimes('2026-12-10', 'secret');
  assert.equal(times.length, 4);
  times.forEach((t, i) => { assert.ok(t >= R.PING_WINDOWS[i][0] && t < R.PING_WINDOWS[i][1]); });
  assert.deepEqual(R.pingTimes('2026-12-10', 'secret'), times);
  assert.notDeepEqual(R.pingTimes('2026-12-11', 'secret'), times);
  assert.equal(R.pingState(700, null, 690), 'later');
  assert.equal(R.pingState(700, null, 705), 'active');
  assert.equal(R.pingState(700, null, 711), 'missed');
  assert.equal(R.pingState(700, 706, 800), 'answered');
});

test('scorecard maths', () => {
  assert.equal(R.periodTarget({ kind: 'sum', target: 8, per: 'w' }, 7), 8);
  assert.equal(R.periodTarget({ kind: 'sum', target: 20, per: 'd' }, 4), 80);
  assert.equal(R.periodTarget({ kind: 'avg', target: 95, per: 'd' }, 30), 95);
  assert.equal(R.kpiScore(40, 80, 'up'), 50);
  assert.equal(R.kpiScore(120, 80, 'up'), 100);
  assert.equal(R.kpiScore(30, 21, 'down'), 70);
  assert.equal(R.kpiScore(14, 21, 'down'), 100);
  assert.equal(R.kpiScore(null, 21, 'down'), null);
  assert.equal(R.weightedMean([{ score: 100, weight: 2 }, { score: 50, weight: 1 }, { score: null, weight: 5 }]), 83);
  assert.equal(R.weightedMean([{ score: null, weight: 1 }]), null);
  assert.equal(R.overallScore(80, 90), 84);
  assert.equal(R.overallScore(null, 90), 90);
  assert.equal(R.overallScore(null, null), null);
  assert.deepEqual([85, 84, 65, 64, null].map((s) => R.band(s).key), ['good', 'warn', 'warn', 'bad', 'none']);
});

test('checklist score: working days only; weekly and monthly tasks count once ended', () => {
  const tasks = [{ _id: 'a', freq: 'd' }, { _id: 'w', freq: 'w' }];
  const done = new Set(['a|2026-12-07', 'a|2026-12-08']); // Mon and Tue done; Wed is off; Thu not done
  const range = R.periodRange('this_week', '2026-12-10');
  // Daily: Mon, Tue, Thu = 3, 2 done. Weekly: not done and the week is not over -> not counted.
  assert.equal(R.checklistScore(tasks, (t, p) => done.has(`${t._id}|${p}`), range, settings, '2026-12-10'), 67);
  const last = R.periodRange('last_week', '2026-12-10');
  assert.equal(R.checklistScore([{ _id: 'w', freq: 'w' }], () => false, last, settings, '2026-12-10'), 0, 'an ended week counts as missed');
  assert.equal(R.checklistScore([], () => true, range, settings, '2026-12-10'), null);
});

test('reviews and appraisal', () => {
  assert.equal(R.reviewDue(null, '2026-12-10').text, 'No review yet');
  assert.equal(R.reviewDue({ date: '2026-11-01', type: 'monthly' }, '2026-12-10').due, true);
  assert.equal(R.reviewDue({ date: '2026-11-28', type: 'weekly' }, '2026-12-10').text, 'Check-in due');
  assert.equal(R.reviewDue({ date: '2026-12-05', type: 'weekly' }, '2026-12-10').due, false);
  assert.match(R.appraisalStance(90), /Strong case/);
  assert.match(R.appraisalStance(70), /Partial/);
  assert.match(R.appraisalStance(40), /Not yet/);
});

test('forms: recurring tasks, KRAs and KPIs', () => {
  assert.deepEqual(readTask({ text: 'Call five new candidates', freq: 'd', forLevel: 'staff', proof: 'number', group: '' }).value, { text: 'Call five new candidates', freq: 'd', forLevel: 'staff', proof: 'number', group: 'General' });
  assert.match(readTask({ text: 'x', freq: 'd', forLevel: 'staff', proof: 'none' }).error, /Write the task/);
  assert.match(readTask({ text: 'A real task', freq: 'y', forLevel: 'staff', proof: 'none' }).error, /how often/);
  assert.match(readTask({ text: 'A real task', freq: 'd', forLevel: 'staff', proof: 'photo' }).error, /proof/);
  assert.deepEqual(readTask({ active: false }, true).value, { active: false });
  assert.match(readKra({ level: 'owner', name: 'X', weight: 10 }).error, /HR or HR Admin/);
  assert.match(readKra({ weight: 120 }, true).error, /percent/);
  assert.match(readKpi({ name: 'Calls', kra: '000000000000000000000000', source: 'nope', kind: 'sum', dir: 'up', per: 'd', target: 1, weight: 1 }).error, /where the value comes from/);
  assert.equal(readKpi({ name: 'Calls', kra: '000000000000000000000000', source: 'manual', kind: 'sum', dir: 'up', per: 'd', target: 20, weight: 1 }).value.target, 20);
});
