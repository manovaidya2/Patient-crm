// Performance (KRA & KPI): the rules, the measure library and who may do what. No database.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ROLES } = require('../constants/roles');
const { HR_ROLES } = require('../hr/constants');
const { apiOpenToRole } = require('../constants/platform');
const { isMonth, daysOfMonth, addMonths, openDays, scoreOf, achievedOf, weighted, buildScore, cleanCard, cardChanges } = require('./rules');
const { MEASURES, BY_KEY, CARD_ROLES, measuresOf, libraryOf, defaultCard } = require('./measures');
const { periodOf, factsFrom, slim } = require('./facts');
const S = require('./service');
const { START_DAY, START_MONTH, hasStarted } = require('./start');
const { canEditRole, canReadAll, isEditor } = require('./controller');

const kpi = (extra = {}) => ({ id: 'k1', name: 'KPI', source: 'auto', measure: 'm', unit: 'number', better: 'high', target: null, weight: 1, scored: true, active: true, ...extra });
const reads = (map) => new Map(Object.entries(map).map(([key, v]) => [key, { key, ok: true, ...v }]));

test('months: days, the month before, and the days the clinic is open', () => {
  assert.equal(isMonth('2026-12'), true); assert.equal(isMonth('2026-13'), false); assert.equal(isMonth('2026-1'), false);
  assert.equal(daysOfMonth('2026-02').length, 28); assert.equal(daysOfMonth('2028-02').length, 29);
  assert.equal(addMonths('2026-01', -1), '2025-12'); assert.equal(addMonths('2026-12', 1), '2027-01');
  // December 2026 has 5 Wednesdays (2, 9, 16, 23, 30): 26 open days; up to the 21st: 18.
  assert.equal(openDays('2026-12', [3]), 26);
  assert.equal(openDays('2026-12', [3], '2026-12-21'), 18);
});

test('a KPI is scored only against a target that somebody set', () => {
  assert.equal(scoreOf({ value: 40, target: null }), null, 'no target, no score');
  assert.equal(scoreOf({ value: null, target: 50 }), null, 'no value, no score');
  assert.equal(scoreOf({ value: 40, target: 50 }), 80);
  assert.equal(scoreOf({ value: 70, target: 50 }), 100, 'never above 100');
  assert.equal(scoreOf({ value: 0, target: 50 }), 0);
  assert.equal(scoreOf({ value: 2, target: 5, better: 'low' }), 100, 'less is better: under the limit is full');
  assert.equal(scoreOf({ value: 10, target: 5, better: 'low' }), 50);
  assert.equal(scoreOf({ value: 3, target: 0, better: 'low' }), 0, 'a limit of 0 that is broken scores 0');
  assert.equal(scoreOf({ value: 0, target: 0, better: 'low' }), 100);
});

test('the weighted average leaves out rows without a score and rows of weight 0', () => {
  assert.equal(weighted([{ score: 100, weight: 1 }, { score: 50, weight: 1 }]), 75);
  assert.equal(weighted([{ score: 100, weight: 3 }, { score: 0, weight: 1 }]), 75);
  assert.equal(weighted([{ score: 100, weight: 1 }, { score: null, weight: 5 }, { score: 0, weight: 0 }]), 100);
  assert.equal(weighted([{ score: null, weight: 1 }]), null);
});

test('a card without targets shows every number and scores nothing', () => {
  const kras = [{ id: 'a', name: 'Work', weight: 1, kpis: [kpi({ id: 'x', measure: 'done' }), kpi({ id: 'y', measure: 'share', unit: 'percent' })] }];
  const built = buildScore({ kras, reads: reads({ done: { value: 12 }, share: { num: 3, den: 4 } }) });
  assert.equal(built.score, null);
  assert.equal(built.scoredKpis, 0); assert.equal(built.totalKpis, 2); assert.equal(built.noTarget, 2);
  assert.deepEqual(built.kras[0].kpis.map((k) => [k.value, k.state]), [[12, 'ok'], [75, 'ok']]);
});

test('scores come from targets; nothing to do is N/A, a broken source is "not available", neither is 0', () => {
  const kras = [
    { id: 'a', name: 'Work', weight: 2, kpis: [kpi({ id: 'x', measure: 'done', target: 20 }), kpi({ id: 'y', measure: 'share', unit: 'percent', target: 90 }), kpi({ id: 'z', measure: 'gone', target: 5 })] },
    { id: 'b', name: 'Quality', weight: 1, kpis: [kpi({ id: 'q', measure: 'empty', unit: 'percent', target: 100 }), kpi({ id: 'r', measure: 'flags', better: 'low', target: 0, scored: false })] },
  ];
  const built = buildScore({ kras, reads: new Map([...reads({ done: { value: 10 }, share: { num: 9, den: 10 }, empty: { num: 0, den: 0 }, flags: { value: 2 } }), ['gone', { key: 'gone', ok: false }]]) });
  const [work, quality] = built.kras;
  assert.deepEqual(work.kpis.map((k) => [k.state, k.score]), [['ok', 50], ['ok', 100], ['unavailable', null]]);
  assert.equal(work.score, 75);
  assert.deepEqual(quality.kpis.map((k) => [k.state, k.value, k.score]), [['no_work', null, null], ['ok', 2, null]], 'a counter is shown, never scored');
  assert.equal(quality.score, null);
  assert.equal(built.score, 75, 'a KRA without a score is left out, not counted as 0');
  assert.equal(built.scoredKpis, 2); assert.equal(built.totalKpis, 4);
});

test('in a running month a monthly count is held against the part of its target that is due by now', () => {
  const kras = [{ id: 'a', name: 'Work', weight: 1, kpis: [kpi({ id: 'x', measure: 'done', target: 100 }), kpi({ id: 'y', measure: 'share', unit: 'percent', target: 80 }), kpi({ id: 'l', measure: 'bad', better: 'low', target: 4 })] }];
  const now = reads({ done: { value: 40 }, share: { num: 4, den: 10 }, bad: { value: 2 } });
  const running = buildScore({ kras, reads: now, share: 0.5, running: true }).kras[0].kpis;
  assert.equal(running[0].targetSoFar, 50); assert.equal(running[0].score, 80, '40 of the 50 due by now');
  assert.equal(running[1].targetSoFar, null); assert.equal(running[1].score, 50, 'a percent is never cut down');
  assert.equal(running[2].targetSoFar, null); assert.equal(running[2].score, 100);
  const over = buildScore({ kras, reads: now, share: 1, running: false }).kras[0].kpis;
  assert.equal(over[0].targetSoFar, null); assert.equal(over[0].score, 40);
});

test('a KPI entered by hand waits until somebody enters it; a KPI switched off is not on the scorecard', () => {
  const kras = [{ id: 'a', name: 'Leads', weight: 1, kpis: [kpi({ id: 'h', source: 'manual', measure: '', target: 30 }), kpi({ id: 'off', measure: 'done', active: false })] }];
  const empty = buildScore({ kras, reads: reads({ done: { value: 3 } }) });
  assert.deepEqual(empty.kras[0].kpis.map((k) => [k.id, k.state, k.score]), [['h', 'not_entered', null]]);
  const filled = buildScore({ kras, manual: new Map([['h', { value: 24, note: 'From the ad sheet', byName: 'Manager' }]]) });
  assert.equal(filled.kras[0].kpis[0].value, 24); assert.equal(filled.kras[0].kpis[0].score, 80); assert.equal(filled.score, 80);
  // A value entered by hand may be a rating, not a running count: half-way through the month it is still held against the whole target.
  const midMonth = buildScore({ kras, manual: new Map([['h', { value: 24 }]]), share: 0.5, running: true }).kras[0].kpis[0];
  assert.equal(midMonth.targetSoFar, null); assert.equal(midMonth.score, 80);
});

test('every role that can have a card has a first card the save rules accept unchanged', () => {
  for (const role of CARD_ROLES) {
    const first = defaultCard(role);
    const cleaned = cleanCard(first, libraryOf(role));
    assert.equal(cleaned.error, undefined, `${role}: ${cleaned.error}`);
    assert.deepEqual(cleaned.kras, first, `${role}: the first card is stored as it is shown`);
    assert.deepEqual(cardChanges(first, cleaned.kras), []);
    assert.ok(first.flatMap((k) => k.kpis).every((k) => k.target === null), `${role}: no target is made up`);
  }
  assert.ok(!CARD_ROLES.includes(ROLES.SALES_TEAM) && !CARD_ROLES.includes(HR_ROLES.STAFF), 'Sales and HR get their cards later');
  for (const role of [ROLES.RECEPTIONIST, ROLES.POST_COUNSELOR, ROLES.IN_TRANSIT, ROLES.MEDICINE_DEPARTMENT, ROLES.ASSISTANT_DOCTOR, ROLES.MANAGER]) assert.ok(defaultCard(role).length >= 3, `${role} starts with KRAs`);
  assert.equal(new Set(MEASURES.map((m) => m.key)).size, MEASURES.length, 'measure keys are unique');
  assert.ok(MEASURES.every((m) => m.roles.every((role) => CARD_ROLES.includes(role))), 'a measure is only for roles that have a card');
});

test('a saved card: new KRAs and KPIs get ids, wrong input is refused with a clear message', () => {
  const lib = libraryOf(ROLES.ASSISTANT_DOCTOR);
  const ok = cleanCard([{ name: '  Care  work ', weight: 2, kpis: [{ source: 'auto', measure: 'pcc.fu', target: '90', weight: 3 }, { source: 'manual', name: 'Parent feedback score', unit: 'number', better: 'high', target: '', how: 'From the feedback form' }] }], lib);
  assert.equal(ok.error, undefined);
  const [kra] = ok.kras;
  assert.equal(kra.name, 'Care work'); assert.equal(kra.weight, 2); assert.ok(kra.id);
  assert.deepEqual(kra.kpis.map((k) => [k.source, k.unit, k.target, k.weight]), [['auto', 'percent', 90, 3], ['manual', 'number', null, 1]]);
  assert.equal(kra.kpis[0].name, BY_KEY.get('pcc.fu').label, 'a CRM KPI without a name takes the measure\'s');
  assert.notEqual(kra.kpis[0].id, kra.kpis[1].id);
  const refuse = (input, text) => assert.match(cleanCard(input, lib).error || '', text);
  refuse([{ name: 'A', kpis: [] }], /needs a name/);
  refuse([{ name: 'Care', kpis: [{ source: 'auto', measure: 'rec.calls' }] }], /measure was not found/);
  refuse([{ name: 'Care', kpis: [{ source: 'auto', measure: 'pcc.fu' }, { source: 'auto', measure: 'pcc.fu' }] }], /twice/);
  refuse([{ name: 'Care', kpis: [{ source: 'auto', measure: 'pcc.fu', target: 140 }] }], /0 to 100/);
  refuse([{ name: 'Care', kpis: [{ source: 'manual', name: 'Calls', target: -1 }] }], /0 or more/);
  refuse([{ name: 'Care', kpis: [] }, { name: 'care', kpis: [] }], /same name/);
  refuse('nothing', /could not be read/);
});

test('the log of a card says what changed', () => {
  const before = defaultCard(ROLES.IN_TRANSIT);
  const after = JSON.parse(JSON.stringify(before));
  after[0].kpis[0].target = 40; after[0].name = 'PO and payment'; after[1].kpis[0].active = false;
  after.push({ id: 'new', name: 'Courtesy', weight: 1, kpis: [{ id: 'm1', name: 'Parent rating', source: 'manual', measure: '', unit: 'number', better: 'high', target: null, weight: 1, scored: true, active: true }] });
  const lines = cardChanges(before, after);
  assert.ok(lines.includes('KRA added: Courtesy'));
  assert.ok(lines.includes('KRA renamed: PO and payment check → PO and payment'));
  assert.ok(lines.includes(`Target of ${before[0].kpis[0].name}: not set → 40`));
  assert.ok(lines.includes(`${before[1].kpis[0].name}: switched off`));
  assert.ok(lines.includes('KPI added: Parent rating (Courtesy)'));
});

test('the measures read the facts; what was not read is "not available", not 0', () => {
  const at = '2027-01-10T06:00:00.000Z';
  const facts = {
    lines: {
      'pc.sessions': [{ at }, { at }, { at }, { at }], 'pc.records': [{ at }, { at }, { at }], 'pc.outcomes': [{ at, tag: 'treatment bought' }, { at, tag: 'not bought' }, { at, tag: 'treatment bought' }, { at, tag: 'treatment bought' }],
      'pc.pos': [{ at }], // the last one was planned for a day before the counting started: it is work done, never "late"
      'pc.followUps': [{ at, due: '2027-01-10T04:00:00.000Z' }, { at, due: '2027-01-08T04:00:00.000Z' }, { at }, { at, due: '2026-12-20T04:00:00.000Z' }],
    },
    digital: { sent: 4, signed: 1 }, tasks: { due: 5, done: 4, onTime: 3, checked: 2, firstPass: 2 }, reports: { expected: 10, sent: 9, onTime: 8, checked: 6, firstPass: 5 }, routine: { total: 0, done: 0 },
    flags: { green: 1, red: 0 }, attendance: null,
  };
  const read = (key) => BY_KEY.get(key).read(facts);
  assert.deepEqual(read('pc.sessions'), { value: 4 });
  assert.deepEqual(read('pc.records'), { num: 3, den: 4 });
  assert.deepEqual(read('pc.bought'), { num: 3, den: 4 });
  assert.deepEqual(read('pc.digitalSigned'), { num: 1, den: 4 });
  assert.deepEqual(read('pc.followUps'), { value: 4 }, 'all four are work done');
  assert.deepEqual(read('pc.followUpsOnDay'), { num: 1, den: 2 }, 'only follow-ups with a planned day; done after the day is late; a plan from before the start is left out');
  assert.deepEqual(read('all.tasksOnTime'), { num: 3, den: 5 });
  assert.deepEqual(read('all.reportsOnTime'), { num: 8, den: 10 });
  assert.deepEqual(read('all.routine'), { num: 0, den: 0 });
  assert.deepEqual(read('all.greenFlags'), { value: 1 });
  assert.equal(read('all.present'), null, 'HR has no record of this login');
  assert.equal(read('all.enquiriesSolved'), null, 'the line was not read');
  // The scorecard of these facts: a share with nothing to do is N/A.
  const kras = [{ id: 'a', name: 'A', weight: 1, kpis: [kpi({ id: '1', measure: 'all.routine', unit: 'percent', target: 90 }), kpi({ id: '2', measure: 'all.present', target: 20 }), kpi({ id: '3', measure: 'pc.bought', unit: 'percent', target: 50 })] }];
  const map = new Map(measuresOf(ROLES.POST_COUNSELOR).map((m) => { const r = m.read(facts); return [m.key, r ? { key: m.key, ok: true, ...r } : { key: m.key, ok: false }]; }));
  assert.deepEqual(buildScore({ kras, reads: map }).kras[0].kpis.map((k) => [k.state, k.score]), [['no_work', null], ['unavailable', null], ['ok', 100]]);
});

test('the month as a period: a running month ends now, a month that is over ends at its last day', () => {
  const now = new Date('2026-12-21T08:00:00.000Z'); // 13:30 in India
  const running = periodOf('2026-12', now, [3]);
  assert.equal(running.running, true); assert.equal(running.lastDay, '2026-12-21'); assert.equal(running.to.getTime(), now.getTime());
  assert.equal(running.openDays, 26); assert.equal(running.openDaysPassed, 18);
  const over = periodOf('2026-11', now, [3]);
  assert.equal(over.running, false); assert.equal(over.lastDay, '2026-11-30'); assert.equal(over.share, 1);
  assert.equal(over.to.toISOString(), '2026-11-30T18:30:00.000Z');
});

test('the percent shown is (actual ÷ target) × 100 and may pass 100; in the averages it counts as 100 at most', () => {
  assert.equal(achievedOf({ value: 60, target: 50 }), 120);
  assert.equal(achievedOf({ value: 40, target: 50 }), 80);
  assert.equal(achievedOf({ value: 40, target: null }), null);
  assert.equal(achievedOf({ value: 10, target: 5, better: 'low' }), 50, 'above the limit: limit ÷ actual');
  assert.equal(achievedOf({ value: 2, target: 5, better: 'low' }), 100);
  const kras = [{ id: 'a', name: 'Work', weight: 1, kpis: [kpi({ id: 'x', measure: 'done', target: 50 }), kpi({ id: 'y', measure: 'share', unit: 'percent', target: 80 })] }];
  const built = buildScore({ kras, reads: reads({ done: { value: 60 }, share: { num: 2, den: 5 } }) });
  assert.deepEqual(built.kras[0].kpis.map((k) => [k.percent, k.score]), [[120, 100], [50, 50]]);
  assert.equal(built.score, 75, 'the 120% counts as 100: (100 + 50) ÷ 2');
});

test('one day is scored from that day\'s numbers: a count against its monthly target ÷ the open days', () => {
  const kras = [{ id: 'a', name: 'Work', weight: 1, kpis: [
    kpi({ id: 'calls', measure: 'calls', target: 260 }), kpi({ id: 'share', measure: 'share', unit: 'percent', target: 80 }),
    kpi({ id: 'bad', measure: 'bad', better: 'low', target: 4 }), kpi({ id: 'hand', source: 'manual', measure: '', target: 10 }), kpi({ id: 'free', measure: 'calls2' }),
  ] }];
  const day = reads({ calls: { value: 12 }, share: { num: 3, den: 4 }, bad: { value: 1 }, calls2: { value: 5 } });
  const open = buildScore({ kras, reads: day, day: { openDays: 26, open: true } });
  const row = Object.fromEntries(open.kras[0].kpis.map((k) => [k.id, k]));
  assert.equal(row.calls.target, 10); assert.equal(row.calls.targetMonth, 260); assert.equal(row.calls.percent, 120); assert.equal(row.calls.score, 100);
  assert.equal(row.share.target, 80); assert.equal(row.share.percent, 94); assert.equal(row.share.score, 94);
  assert.equal(row.bad.judged, 'month'); assert.equal(row.bad.score, null); assert.equal(row.bad.value, 1, 'a "lower is better" count is shown, and judged over the month');
  assert.equal(row.hand.judged, 'month'); assert.equal(row.hand.state, 'monthly');
  assert.equal(row.free.score, null, 'no target, no score');
  assert.equal(open.score, 97); assert.equal(open.scoredKpis, 2); assert.equal(open.totalKpis, 3, 'the two judged over the month are not asked of a day');
  // A closed day: a count has no target that day; a percent is still a percent.
  const closed = buildScore({ kras, reads: day, day: { openDays: 26, open: false } }).kras[0].kpis;
  assert.equal(closed[0].judged, 'closed'); assert.equal(closed[0].score, null); assert.equal(closed[1].score, 94);
  // A small monthly target keeps two decimals for the day.
  assert.equal(buildScore({ kras: [{ id: 'a', name: 'W', weight: 1, kpis: [kpi({ measure: 'calls', target: 13 })] }], reads: day, day: { openDays: 26, open: true } }).kras[0].kpis[0].target, 0.5);
});

test('the same records give the month and each day: the days add up to the month', () => {
  const rec = (at, extra = {}) => slim({ at: new Date(at), ...extra });
  const lines = { 'pc.sessions': [rec('2026-12-03T06:00:00Z'), rec('2026-12-03T09:00:00Z'), rec('2026-12-04T06:00:00Z')], 'pc.outcomes': [rec('2026-12-03T07:00:00Z', { tag: 'treatment bought' }), rec('2026-12-04T07:00:00Z', { tag: 'not bought' })] };
  const tasks = { items: [{ day: '2026-12-03', done: true, onTime: true }, { day: '2026-12-04', done: false, onTime: false }], make: (list) => ({ due: list.length, onTime: list.filter((t) => t.onTime).length }) };
  const month = factsFrom(lines, { tasks, attendance: null });
  const third = factsFrom(lines, { tasks, attendance: null }, '2026-12-03');
  const fifth = factsFrom(lines, { tasks, attendance: null }, '2026-12-05');
  assert.equal(month.lines['pc.sessions'].length, 3); assert.equal(third.lines['pc.sessions'].length, 2); assert.equal(fifth.lines['pc.sessions'].length, 0);
  assert.deepEqual(month.tasks, { due: 2, onTime: 1 }); assert.deepEqual(third.tasks, { due: 1, onTime: 1 }); assert.deepEqual(fifth.tasks, { due: 0, onTime: 0 });
  assert.equal(month.attendance, null); assert.equal(third.attendance, null, 'what could not be read is not available on any day');
  // Kept small: a day holds only a share with something due and a count above 0.
  const role = ROLES.POST_COUNSELOR;
  const keys = (facts) => S.dayReadsOf(role, facts).map((r) => r.k).sort();
  assert.deepEqual(keys(third), ['all.tasksOnTime', 'pc.bought', 'pc.decisions', 'pc.sessions'].sort(), 'a line that was not read (pc.records) is in no day');
  assert.deepEqual(keys(fifth), []);
  assert.deepEqual(S.dayReadsOf(role, third).find((r) => r.k === 'pc.sessions'), { k: 'pc.sessions', v: 2 });
  assert.deepEqual(S.dayReadsOf(role, third).find((r) => r.k === 'pc.decisions'), { k: 'pc.decisions', n: 1, d: 2 });
});

test('a kept scorecard opens any of its days, and gives the month day by day for the graphs', () => {
  const card = [{ id: 'a', name: 'Sessions', weight: 1, kpis: [kpi({ id: 's', measure: 'pc.sessions', target: 52 }), kpi({ id: 'b', measure: 'pc.bought', unit: 'percent', target: 50 }), kpi({ id: 'p', measure: 'all.present' })] }];
  const doc = {
    final: false, period: { openDays: 26, openDaysPassed: 3 }, card,
    reads: [{ key: 'pc.sessions', ok: true, value: 5 }, { key: 'pc.bought', ok: true, num: 2, den: 4 }, { key: 'all.present', ok: false }],
    days: [
      { day: '2026-12-01', open: true, reads: [{ k: 'pc.sessions', v: 3 }, { k: 'pc.bought', n: 2, d: 2 }] },
      { day: '2026-12-02', open: false, reads: [] },
      { day: '2026-12-03', open: true, reads: [{ k: 'pc.sessions', v: 1 }, { k: 'pc.bought', n: 0, d: 2 }] },
      { day: '2026-12-04', open: true, reads: [] },
    ],
  };
  const first = S.dayView(doc, '2026-12-01');
  assert.deepEqual(first.kras[0].kpis.map((k) => [k.id, k.value, k.target, k.percent, k.state]), [['s', 3, 2, 150, 'ok'], ['b', 100, 50, 200, 'ok'], ['p', null, null, null, 'unavailable']]);
  assert.equal(first.score, 100); assert.equal(first.open, true);
  const quiet = S.dayView(doc, '2026-12-04');
  assert.deepEqual(quiet.kras[0].kpis.map((k) => [k.value, k.state, k.score]), [[0, 'ok', 0], [null, 'no_work', null], [null, 'unavailable', null]], 'a day without a record: 0 for a count, N/A for a share');
  assert.equal(S.dayView(doc, '2026-12-09'), null, 'a day that is not counted yet');
  const daily = S.dailyOf(doc);
  assert.deepEqual(daily.days, ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
  assert.deepEqual(daily.open, [true, false, true, true]);
  assert.deepEqual(daily.score, [100, null, 25, 0], 'the closed day has no score');
  assert.deepEqual(daily.kras, [{ id: 'a', score: [100, null, 25, 0] }]);
  assert.deepEqual(daily.kpis[0], { id: 's', target: 2, values: [3, 0, 1, 0], percent: [150, null, 50, 0] });
  assert.deepEqual(daily.kpis[1], { id: 'b', target: 50, values: [100, null, 0, null], percent: [200, null, 0, null] });
  assert.deepEqual(S.daysWithScores(doc, card).map((d) => [d.day, d.score, d.scoredKpis, d.totalKpis]), [['2026-12-01', 100, 2, 3], ['2026-12-02', null, 0, 2], ['2026-12-03', 25, 2, 3], ['2026-12-04', 0, 1, 3]]);
  assert.equal(S.dailyOf({ ...doc, days: [] }), null);
  // A scorecard kept the old way (without its days) is counted again, even of a month that is over.
  assert.equal(S.isStale({ final: true, shape: 1, countedAt: new Date() }), true);
  assert.equal(S.isStale({ final: true, shape: S.SHAPE, countedAt: new Date('2026-01-01') }), false);
});

test('counting starts on 22 December 2026: nothing earlier, and that month is counted from that day', () => {
  assert.equal(START_DAY, '2026-12-22'); assert.equal(START_MONTH, '2026-12');
  assert.equal(hasStarted(new Date('2026-12-21T18:29:00.000Z')), false, '11:59 pm on 21 December in India');
  assert.equal(hasStarted(new Date('2026-12-21T18:30:00.000Z')), true, 'midnight in India');
  // December 2026 from the 22nd: 10 days, 8 of them open (the 23rd and the 30th are Wednesdays), of the month's 26.
  const first = periodOf('2026-12', new Date('2027-01-05T08:00:00.000Z'), [3], START_DAY);
  assert.equal(first.firstDay, '2026-12-22'); assert.equal(first.days.length, 10); assert.equal(first.openDays, 8); assert.equal(first.openDaysPassed, 8); assert.equal(first.fullOpenDays, 26);
  // Its scorecard: a monthly target of 260 calls is 260 × 8 ÷ 26 = 80 for those days, also once the month is over.
  const doc = { final: true, period: { openDays: 8, openDaysPassed: 8, fullOpenDays: 26 }, reads: [{ key: 'calls', ok: true, value: 60 }, { key: 'bad', ok: true, value: 3 }] };
  const cardOf = [{ id: 'a', name: 'Work', weight: 1, kpis: [kpi({ id: 'c', measure: 'calls', target: 260 }), kpi({ id: 'l', measure: 'bad', better: 'low', target: 4 })] }];
  const rows = buildScore({ kras: cardOf, reads: new Map(doc.reads.map((r) => [r.key, r])), share: 8 / 26, running: false }).kras[0].kpis;
  assert.equal(rows[0].targetSoFar, 80); assert.equal(rows[0].percent, 75); assert.equal(rows[1].targetSoFar, null); assert.equal(rows[1].score, 100, 'an "at most" limit is not cut down');
  // One day of it is held against 260 ÷ 26 = 10 (the whole month's open days, not the 8 counted).
  const one = S.scoreDay({ ...doc, card: cardOf }, cardOf, { day: '2026-12-22', open: true, reads: [{ k: 'calls', v: 12 }] }).kras[0].kpis[0];
  assert.equal(one.target, 10); assert.equal(one.percent, 120);
  // A period inside it: 2 open days of 26.
  const span = S.rangeOf([{ ...doc, card: cardOf, days: [{ day: '2026-12-22', open: true, reads: [{ k: 'calls', v: 12 }] }, { day: '2026-12-23', open: false, reads: [] }, { day: '2026-12-24', open: true, reads: [{ k: 'calls', v: 8 }] }] }], cardOf, '2026-12-22', '2026-12-24').kras[0].kpis[0];
  assert.equal(span.value, 20); assert.equal(span.target, 20); assert.equal(span.percent, 100);
  // A month the counting starts inside begins on the start day; its open days are counted from there.
  const now = new Date('2026-12-21T08:00:00.000Z');
  const part = periodOf('2026-12', now, [3], '2026-12-15');
  assert.equal(part.firstDay, '2026-12-15'); assert.equal(part.days.length, 17); assert.equal(part.openDays, 14); assert.equal(part.openDaysPassed, 6);
  assert.equal(part.from.toISOString(), '2026-12-14T18:30:00.000Z'); assert.equal(part.fullOpenDays, 26);
  const next = periodOf('2027-01', new Date('2027-02-03T08:00:00.000Z'), [3], START_DAY);
  assert.equal(next.days.length, 31); assert.equal(next.openDays, next.fullOpenDays, 'the months after it are whole');
});

test('a period of days is the kept days of its months added up', () => {
  const card = (sessions) => [{ id: 'a', name: 'Sessions', weight: 1, kpis: [kpi({ id: 's', measure: 'pc.sessions', target: sessions }), kpi({ id: 'b', measure: 'pc.bought', unit: 'percent', target: 50 }), kpi({ id: 'low', measure: 'all.redFlags', better: 'low', target: 2 }), kpi({ id: 'hand', source: 'manual', measure: '', target: 10 })] }];
  const reads = [{ key: 'pc.sessions', ok: true, value: 0 }, { key: 'pc.bought', ok: true, num: 0, den: 0 }, { key: 'all.redFlags', ok: true, value: 0 }, { key: 'all.present', ok: false }];
  const january = { month: '2027-01', period: { openDays: 26 }, card: card(52), reads, unavailable: ['Attendance'], days: [
    { day: '2027-01-29', open: true, reads: [{ k: 'pc.sessions', v: 3 }, { k: 'pc.bought', n: 1, d: 2 }] },
    { day: '2027-01-30', open: true, reads: [{ k: 'pc.sessions', v: 2 }, { k: 'all.redFlags', v: 1 }] },
    { day: '2027-01-31', open: true, reads: [{ k: 'pc.sessions', v: 9 }] },
  ] };
  const february = { month: '2027-02', period: { openDays: 24 }, card: card(48), reads, unavailable: [], days: [
    { day: '2027-02-01', open: true, reads: [{ k: 'pc.sessions', v: 4 }, { k: 'pc.bought', n: 2, d: 2 }] },
    { day: '2027-02-02', open: true, reads: [] },
    { day: '2027-02-03', open: false, reads: [{ k: 'pc.sessions', v: 1 }] },
    { day: '2027-02-04', open: true, reads: [{ k: 'pc.sessions', v: 7 }] },
  ] };
  // 30 January to 3 February: 2 open days of January (target 52 ÷ 26 a day) and 2 open days of February (48 ÷ 24).
  const range = S.rangeOf([january, february], card(48), '2027-01-30', '2027-02-03');
  const row = Object.fromEntries(range.kras[0].kpis.map((k) => [k.id, k]));
  assert.equal(range.days, 5); assert.equal(range.openDays, 4);
  assert.equal(row.s.value, 16, '2 + 9 + 4 + 0 + 1'); assert.equal(row.s.target, 8, '2 × 2 + 2 × 2'); assert.equal(row.s.targetMonth, 48); assert.equal(row.s.percent, 200); assert.equal(row.s.score, 100); assert.equal(row.s.span, 'range');
  assert.deepEqual([row.b.num, row.b.den, row.b.value, row.b.score], [2, 2, 100, 100], 'only the days inside the period');
  assert.equal(row.low.value, 1); assert.equal(row.low.target, 0.32, 'a limit is cut to the period the same way: 2 × 2 ÷ 26 + 2 × 2 ÷ 24'); assert.equal(row.low.score, 32);
  assert.equal(row.hand.judged, 'month', 'a by-hand KPI is judged by month');
  assert.equal(range.score, 77, '(100 + 100 + 32) ÷ 3'); assert.deepEqual(range.unavailable, ['Attendance']);
  // One whole month as a period is that month.
  const whole = S.rangeOf([february], card(48), '2027-02-01', '2027-02-28').kras[0].kpis[0];
  assert.equal(whole.value, 12); assert.equal(whole.target, 6, 'the 3 open days kept so far of 24: 48 × 3 ÷ 24');
  assert.deepEqual(S.monthsBetween('2027-01-30', '2027-03-01'), ['2027-01', '2027-02', '2027-03']);
});

test('who runs the cards: Admin, Manager and HR; nobody their own role\'s card, except the Admin', () => {
  const user = (role) => ({ role });
  for (const role of [ROLES.ADMIN, ROLES.MANAGER, HR_ROLES.ADMIN, HR_ROLES.STAFF]) assert.equal(isEditor(user(role)), true, role);
  for (const role of [ROLES.DOCTOR, ROLES.ASSISTANT_DOCTOR, ROLES.SALES_TEAM]) assert.equal(isEditor(user(role)), false, role);
  assert.equal(canReadAll(user(ROLES.DOCTOR)), true); assert.equal(canReadAll(user(ROLES.RECEPTIONIST)), false);
  assert.equal(canEditRole(user(ROLES.ADMIN), ROLES.MANAGER), true);
  assert.equal(canEditRole(user(ROLES.MANAGER), ROLES.ASSISTANT_DOCTOR), true);
  assert.equal(canEditRole(user(ROLES.MANAGER), ROLES.MANAGER), false);
  assert.equal(canEditRole(user(HR_ROLES.STAFF), ROLES.MANAGER), true);
  assert.equal(canEditRole(user(HR_ROLES.ADMIN), ROLES.DOCTOR), true);
  assert.equal(canEditRole(user(ROLES.DOCTOR), ROLES.ASSISTANT_DOCTOR), false);
});

test('the logins of every business system reach the Performance API, and nothing else of Operation opens for HR', () => {
  for (const role of [HR_ROLES.ADMIN, HR_ROLES.STAFF, ROLES.SALES_TEAM, ROLES.ASSISTANT_DOCTOR]) assert.equal(apiOpenToRole(role, '/api/performance/cards?x=1'), true, role);
  assert.equal(apiOpenToRole(HR_ROLES.STAFF, '/api/daily/team'), false);
  assert.equal(apiOpenToRole(HR_ROLES.STAFF, '/api/performance-old'), false);
});

// ---- Done in time, and what is scored on the first card (asked 2026-12-22) ----
test('"done in time": working days from the day the work came, held against the time the card allows', () => {
  // January 2027: the 6th is a Wednesday (closed). Times are in India: 06:00 UTC = 11:30.
  const rec = (came, at) => ({ came: `${came}T06:00:00.000Z`, at: `${at}T06:00:00.000Z` });
  const facts = { weeklyOff: [3], lines: { 'it.payVerified': [
    rec('2027-01-04', '2027-01-04'), // the same day
    rec('2027-01-04', '2027-01-05'), // the next working day
    rec('2027-01-05', '2027-01-07'), // the 6th is closed: still the next working day
    rec('2027-01-06', '2027-01-07'), // came on a closed day: counts from the 7th, so the same day
    rec('2027-01-04', '2027-01-09'), // the 5th, 7th, 8th, 9th: 4 working days
    rec('2026-12-20', '2027-01-04'), // came before the counting started: not judged
    { at: '2027-01-04T06:00:00.000Z' }, // the CRM does not know when it came: not judged
  ] } };
  const read = BY_KEY.get('it.payVerifiedInTime').read(facts);
  assert.deepEqual(read, { num: 2, den: 5, within: [2, 4, 4, 4] });
  assert.deepEqual(BY_KEY.get('it.payVerified').read(facts), { value: 7 }, 'the count keeps all the work done');
  assert.equal(BY_KEY.get('it.payVerifiedInTime').read({ lines: {} }), null, 'the line was not read');
  // A record without `came` but with a planned day counts from that day (a post-counselling record of a visit).
  assert.deepEqual(BY_KEY.get('pc.recordsInTime').read({ lines: { 'pc.records': [{ at: '2027-01-05T06:00:00.000Z', due: '2027-01-04' }] } }), { num: 0, den: 1, within: [0, 1, 1, 1] });
  // Only what the KPI is about: courier orders (pickups wait for the patient), and the accept step of a medicine order.
  assert.equal(BY_KEY.get('it.dispatchedInTime').read({ lines: { 'it.dispatched': [{ ...rec('2027-01-04', '2027-01-04'), tag: 'courier' }, { ...rec('2027-01-04', '2027-01-09'), tag: 'pickup' }] } }).den, 1);
  assert.equal(BY_KEY.get('md.acceptedInTime').read({ lines: { 'md.steps': [{ ...rec('2027-01-04', '2027-01-04'), tag: 'Accept Order' }, { ...rec('2027-01-04', '2027-01-09'), tag: 'Preparation' }] } }).den, 1);

  // The card's "Time allowed" picks which of them counts.
  const row = (allow) => buildScore({ kras: [{ id: 'a', name: 'A', weight: 1, kpis: [kpi({ measure: 'it.payVerifiedInTime', unit: 'percent', target: 80, ...(allow === undefined ? {} : { allow }) })] }], reads: reads({ 'it.payVerifiedInTime': read }) }).kras[0].kpis[0];
  assert.deepEqual([row().num, row().den, row().value, row().allowText], [2, 5, 40, 'The same day'], 'the same day until somebody changes it');
  assert.deepEqual([row(1).num, row(1).value, row(1).score, row(1).allowText], [4, 80, 100, 'By the next working day']);
  assert.equal(row(9).allow, 3, 'a place that does not exist is the longest time');
  assert.equal(row(1).timed, true);
});

test('a day and a period keep the "done in time" numbers of each time allowed', () => {
  const kras = [{ id: 'a', name: 'A', weight: 1, kpis: [kpi({ id: 't', measure: 'it.payVerifiedInTime', unit: 'percent', target: 100, allow: 1 })] }];
  const doc = (month, days) => ({ month, final: true, card: kras, period: { openDays: 26, fullOpenDays: 26, openDaysPassed: 26 }, reads: [{ key: 'it.payVerifiedInTime', ok: true, num: 0, den: 0, within: [0, 0, 0, 0] }], days });
  const first = doc('2027-01', [{ day: '2027-01-04', open: true, reads: [{ k: 'it.payVerifiedInTime', n: 1, d: 4, w: [1, 3, 4, 4] }] }, { day: '2027-01-05', open: true, reads: [] }]);
  const day = S.dayView(first, '2027-01-04').kras[0].kpis[0];
  assert.deepEqual([day.num, day.den, day.value], [3, 4, 75], 'the day uses the time the card allows');
  assert.equal(S.dayView(first, '2027-01-05').kras[0].kpis[0].state, 'no_work', 'a day without such work has no percent');
  const second = doc('2027-02', [{ day: '2027-02-01', open: true, reads: [{ k: 'it.payVerifiedInTime', n: 2, d: 2, w: [2, 2, 2, 2] }] }]);
  const span = S.rangeOf([first, second], kras, '2027-01-01', '2027-02-28').kras[0].kpis[0];
  assert.deepEqual([span.num, span.den, span.value], [5, 6, 83.3], 'the days of both months added up, for the same time allowed');
});

test('a card keeps the time allowed of an "in time" KPI, and its log says when it changed', () => {
  const library = libraryOf(ROLES.IN_TRANSIT);
  const first = defaultCard(ROLES.IN_TRANSIT);
  const timed = first.flatMap((k) => k.kpis).find((k) => k.measure === 'it.payVerifiedInTime');
  assert.equal(timed.allow, 0);
  const sent = JSON.parse(JSON.stringify(first));
  sent.flatMap((k) => k.kpis).find((k) => k.measure === 'it.payVerifiedInTime').allow = 2;
  sent.flatMap((k) => k.kpis).find((k) => k.measure === 'it.payVerified').allow = 2; // not an "in time" KPI: not kept
  const saved = cleanCard(sent, library).kras;
  const all = saved.flatMap((k) => k.kpis);
  assert.equal(all.find((k) => k.measure === 'it.payVerifiedInTime').allow, 2);
  assert.equal('allow' in all.find((k) => k.measure === 'it.payVerified'), false);
  assert.deepEqual(cardChanges(first, saved), ['Time allowed for Payments verified in time: the same day → within 2 working days']);
  for (const bad of [7, 1.5, 'soon', -1]) {
    const wrong = JSON.parse(JSON.stringify(first));
    wrong.flatMap((k) => k.kpis).find((k) => k.measure === 'it.payVerifiedInTime').allow = bad;
    assert.match(cleanCard(wrong, library).error, /time allowed/, `allow ${bad}`);
  }
});

test('the first cards: a number is scored only for follow-ups and tasks; other work is scored on time and completeness', () => {
  const scoredCounts = (role) => defaultCard(role).flatMap((k) => k.kpis).filter((k) => k.scored && k.unit === 'number').map((k) => k.measure).sort();
  assert.deepEqual(scoredCounts(ROLES.RECEPTIONIST), ['all.tasksCount']);
  assert.deepEqual(scoredCounts(ROLES.POST_COUNSELOR), ['all.tasksCount', 'pc.followUps']);
  assert.deepEqual(scoredCounts(ROLES.IN_TRANSIT), ['all.tasksCount']);
  assert.deepEqual(scoredCounts(ROLES.MEDICINE_DEPARTMENT), ['all.tasksCount']);
  assert.deepEqual(scoredCounts(ROLES.ASSISTANT_DOCTOR), ['all.tasksCount', 'pcc.fuCount']);
  assert.deepEqual(scoredCounts(ROLES.MANAGER), ['all.tasksCount']);
  // Every "in time" measure is a percent with a time allowed; every role that does CRM work has at least one.
  for (const m of MEASURES.filter((x) => x.timed)) assert.equal(m.unit, 'percent', m.key);
  for (const role of [ROLES.RECEPTIONIST, ROLES.POST_COUNSELOR, ROLES.IN_TRANSIT, ROLES.MEDICINE_DEPARTMENT, ROLES.ASSISTANT_DOCTOR]) assert.ok(measuresOf(role).some((m) => m.timed && !m.off), role);
  // The counts of the tasks: given and self-added alike (both are tasks of the person that were due).
  assert.deepEqual(BY_KEY.get('all.tasksCount').read({ lines: {}, tasks: { due: 5, done: 4, onTime: 3, checked: 2, firstPass: 2 } }), { value: 4 });
  assert.deepEqual(BY_KEY.get('pcc.fuCount').read({ lines: {}, sessions: { all: { due: 9, done: 7 }, FU: { due: 4, done: 3 } } }), { value: 3 });
  assert.equal(BY_KEY.get('pcc.fuCount').read({ lines: {} }), null);
  // The record the measures get keeps when the work came.
  assert.equal(slim({ at: '2027-01-04T06:00:00.000Z', came: '2027-01-03T06:00:00.000Z' }).came, '2027-01-03T06:00:00.000Z');
});
