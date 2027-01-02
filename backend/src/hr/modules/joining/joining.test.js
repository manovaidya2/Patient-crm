const test = require('node:test');
const assert = require('node:assert/strict');
const { trpScore, probationInfo, monthRange, shiftMonth, monthsBetween, kpiValue, kpiAttainment, performanceScore, growthRecommendation, onboardingProgress, scalePay } = require('./rules');
const { defaultLibrary, readLibraryPart } = require('./service');

const crit = defaultLibrary().trpCrit;
const all = (r) => Object.fromEntries(crit.map((c) => [c.key, r]));

test('the default libraries match the sample', () => {
  const lib = defaultLibrary();
  assert.equal(lib.onbItems.length, 20);
  assert.equal(lib.trpCrit.length, 8);
  assert.equal(lib.trpCrit.reduce((a, c) => a + c.weight, 0), 13.5);
  assert.equal(lib.trpCrit.filter((c) => c.critical).length, 3);
  assert.equal(lib.kpis.length, 31);
  assert.equal(lib.kpis.find((k) => k.name === 'Order errors').better, 'lower');
  assert.equal(lib.kpis.find((k) => k.name === 'Time to hire (days)').better, 'lower');
  assert.equal(lib.kpis.find((k) => k.name === 'Calls made per day').better, 'higher');
  assert.equal(lib.skills.length, 7);
});

test('TRP score and suggestion', () => {
  assert.equal(trpScore(crit, {}).pct, null);
  const partial = trpScore(crit, { [crit[0].key]: 5 });
  assert.equal(partial.complete, false);
  assert.equal(partial.suggestion, '');
  assert.equal(trpScore(crit, all(4)).pct, 80);
  assert.equal(trpScore(crit, all(4)).suggestion, 'Select');
  assert.equal(trpScore(crit, all(3)).suggestion, 'Extend', '60%');
  assert.equal(trpScore(crit, all(2)).suggestion, 'Not selected');
  const critical = trpScore(crit, { ...all(5), [crit[2].key]: 2 });
  assert.equal(critical.suggestion, 'Not selected');
  assert.deepEqual(critical.failed, ['Integrity and honesty']);
  assert.equal(trpScore(crit, all(3), { trpSelect: 60, trpExtend: 50 }).suggestion, 'Select', 'thresholds from settings');
});

test('probation: reviews at day 30, 60 and 90, extension', () => {
  const info = probationInfo('2026-10-01', {}, { probationDays: 90 }, '2026-11-15');
  assert.equal(info.day, 45);
  assert.equal(info.ends, '2026-12-30');
  assert.deepEqual(info.checkpoints.map((c) => c.day), [30, 60, 90]);
  assert.equal(info.next.day, 30);
  assert.equal(info.overdue, true);
  const after = probationInfo('2026-10-01', { reviews: [{ day: 30 }] }, { probationDays: 90 }, '2026-11-15');
  assert.equal(after.next.day, 60);
  assert.equal(after.overdue, false);
  const extended = probationInfo('2026-10-01', { reviews: [{ day: 30 }, { day: 60 }, { day: 90 }], extendedUntil: '2027-01-30' }, { probationDays: 90 }, '2027-01-02');
  assert.equal(extended.ends, '2027-01-30');
  assert.equal(extended.next.date, '2027-01-30');
  assert.equal(probationInfo('', {}, {}, '2026-12-09').day, null);
});

test('months', () => {
  assert.deepEqual(monthRange('2026-02'), { from: '2026-02-01', to: '2026-02-28', n: 28 });
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(monthsBetween('2025-12-10', '2026-12-09'), 11);
  assert.equal(monthsBetween('2025-12-09', '2026-12-09'), 12);
  assert.equal(monthsBetween('2027-01-01', '2026-12-09'), 0);
});

test('KPI value and attainment', () => {
  const avg = { kind: 'avg', target: 60, per: 'd', better: 'higher' };
  assert.equal(kpiValue(avg, []), null);
  assert.equal(kpiValue(avg, [50, 70]), 60);
  assert.equal(kpiAttainment(avg, 30, 30), 50);
  assert.equal(kpiAttainment(avg, 90, 30), 100, 'capped at 100');
  const weekly = { kind: 'sum', target: 10, per: 'w', better: 'higher' };
  assert.equal(kpiAttainment(weekly, 20, 28), 50, '28 days = 4 weeks = 40 target');
  const errors = { kind: 'sum', target: 0, per: 'm', better: 'lower' };
  assert.equal(kpiAttainment(errors, 0, 30), 100);
  assert.equal(kpiAttainment(errors, 2, 30), 0);
  const wait = { kind: 'avg', target: 15, per: 'd', better: 'lower' };
  assert.equal(kpiAttainment(wait, 30, 30), 50);
});

test('performance score leaves out parts with no data', () => {
  const kpis = [{ key: 'a', kind: 'avg', target: 100, per: 'd', better: 'higher', weight: 1 }];
  const only = performanceScore({ kpis, entries: [{ kpiKey: 'a', value: 80 }], days: 30 });
  assert.equal(only.kpi, 80);
  assert.equal(only.att, null);
  assert.equal(only.overall, 80);
  const full = performanceScore({ kpis, entries: [{ kpiKey: 'a', value: 80 }], attendance: 90, feedbackRatings: [5, 3], weights: { wKpi: 60, wAttendance: 20, wFeedback: 20 }, days: 30 });
  assert.equal(full.fb, 80);
  assert.equal(full.overall, 82);
  assert.equal(performanceScore({ attendance: { attPct: 90, punctuality: 70 } }).att, 80);
  assert.equal(performanceScore({}).overall, null);
});

test('growth recommendation', () => {
  assert.equal(growthRecommendation({ pipOpen: true }).label, 'PIP in progress');
  assert.equal(growthRecommendation({ monthScores: [80, null, null] }).label, 'Not enough data yet');
  assert.equal(growthRecommendation({ monthScores: [50, 55, null] }).label, 'Consider a PIP');
  assert.equal(growthRecommendation({ monthScores: [90, 88, 86], monthsSinceChange: 12 }).label, 'Increment review now');
  assert.equal(growthRecommendation({ monthScores: [90, 88, 86], monthsSinceChange: 7 }).label, 'Strong: increment at 12 months');
  assert.equal(growthRecommendation({ monthScores: [90, 88, 86], monthsSinceChange: 3 }).label, 'On track');
  assert.equal(growthRecommendation({ monthScores: [65, 62] }).label, 'Needs coaching');
});

test('onboarding progress and pay scaling', () => {
  const items = [{ key: 'a' }, { key: 'b' }, { key: 'c' }, { key: 'd' }];
  assert.deepEqual(onboardingProgress(items, ['a', 'x']), { done: 1, total: 4, percent: 25, complete: false });
  assert.equal(onboardingProgress(items, ['a', 'b', 'c', 'd']).complete, true);
  assert.deepEqual(scalePay({}, 20000), { ctc: 20000, basic: 12000, hra: 5000, allowance: 3000, monthDays: 0 });
  assert.deepEqual(scalePay({ basic: 6000, hra: 2500, allowance: 1500, monthDays: 30 }, 12000), { ctc: 12000, basic: 7200, hra: 3000, allowance: 1800, monthDays: 30 });
});

test('library lists are checked', () => {
  assert.match(readLibraryPart('onbItems', []).error, /at least one/);
  assert.match(readLibraryPart('onbItems', [{ phase: 'Day 1', task: '' }]).error, /write the task/);
  const kept = readLibraryPart('onbItems', [{ key: 'onb_1', phase: 'Day 1', task: 'Welcome', owner: 'mgr' }], [{ key: 'onb_1' }]).value;
  assert.deepEqual(kept, [{ key: 'onb_1', phase: 'Day 1', task: 'Welcome', owner: 'mgr' }]);
  assert.match(readLibraryPart('trpCrit', [{ name: 'X', weight: 0 }]).error, /weight/);
  assert.deepEqual(readLibraryPart('skills', ['A', ' a ', 'B', '']).value, ['A', 'B']);
  assert.match(readLibraryPart('kpis', [{ name: 'Calls', family: 'nope', target: 1 }]).error, /role family/);
  assert.equal(readLibraryPart('kpis', [{ name: 'Calls', family: 'counsellor', target: 5, kind: 'sum', per: 'w' }]).value[0].kind, 'sum');
  assert.match(readLibraryPart('bad', []).error, /Unknown/);
});

// ---------- Probation report ----------
const { periodAttendance, checkPoints, monthsOf } = require('./probationReport');

test('probation report: attendance of the period', () => {
  const marks = new Map([
    ['2026-12-01', { code: 'P', workMinutes: 480 }], ['2026-12-03', { code: 'A', note: 'No call' }], ['2026-12-04', { code: 'H', inTime: '14:10' }],
    ['2026-12-05', { code: 'L', workMinutes: 420, ruleNote: 'Came 11:20' }], ['2026-12-07', { code: 'V', leaveName: 'Casual leave' }],
  ]);
  // 2 Dec 2026 is a Wednesday (weekly off 3); 6 Dec has no mark; 8-10 Dec are after "today".
  const a = periodAttendance({ from: '2026-12-01', to: '2026-12-10', marks, holidays: new Set(), weeklyOff: 3, today: '2026-12-07' });
  assert.equal(a.to, '2026-12-07');
  assert.equal(a.days, 7);
  assert.deepEqual([a.counts.P, a.counts.L, a.counts.H, a.counts.A, a.counts.V, a.counts.W, a.unmarked], [1, 1, 1, 1, 1, 1, 1]);
  assert.equal(a.attPct, 70); // (1 + 1 + 0.5 + 1) of 5 marked working days
  assert.equal(a.punct, 50);
  assert.equal(a.avgWorkMinutes, 450);
  assert.deepEqual(a.exceptions.map((e) => `${e.date} ${e.label}`), ['2026-12-03 Absent', '2026-12-04 Half day', '2026-12-05 Short leave', '2026-12-07 Paid leave']);
  assert.equal(a.exceptions[3].note, 'Casual leave');
  assert.equal(periodAttendance({ from: '2026-12-01', to: '2026-12-05', today: '2026-12-05', weeklyOff: 3 }).attPct, null);
});

test('probation report: what to check before confirming', () => {
  const tones = (points, word) => points.find((p) => p.text.includes(word))?.tone;
  const good = checkPoints({
    info: { checkpoints: [{ day: 30, date: '2026-10-01', done: true }] }, reviews: [{ day: 30, rating: 4, recommendation: 'Confirm' }], trp: { decision: 'Select', pct: 82, failed: [] },
    onboarding: { complete: true, done: 20, total: 20 }, attendance: { attPct: 96, unmarked: 0, counts: { A: 0, H: 0, L: 1, V: 0, U: 0 } }, score: 81, today: '2026-12-15',
  });
  assert.ok(good.every((p) => p.tone === 'good'), JSON.stringify(good));
  const bad = checkPoints({
    info: { checkpoints: [{ day: 30, date: '2026-10-01', done: false }] }, reviews: [], trp: { decision: '', pct: 50, failed: ['Integrity and honesty'] },
    onboarding: { complete: false, done: 5, total: 20 }, attendance: { attPct: 60, unmarked: 3, counts: { A: 6, H: 0, L: 0, V: 0, U: 0 } }, score: 55, warnings: 2, pipOpen: true, grievancesOpen: 1, today: '2026-12-15',
  });
  assert.equal(tones(bad, 'No probation review'), 'bad');
  assert.equal(tones(bad, 'day 30 review was due'), 'warn');
  assert.equal(tones(bad, 'Performance score 55%'), 'bad');
  assert.equal(tones(bad, 'Attendance 60%'), 'bad');
  assert.equal(tones(bad, '3 working days are not marked'), 'warn');
  assert.equal(tones(bad, 'Integrity and honesty'), 'bad');
  assert.equal(tones(bad, '2 warnings'), 'bad');
  assert.equal(tones(bad, 'PIP'), 'bad');
  assert.equal(tones(bad, '15 of 20 items'), 'warn');
  assert.equal(tones(checkPoints({ today: '2026-12-15' }), 'No performance score'), 'warn');
});

test('probation report: the months of the period (six at most)', () => {
  assert.deepEqual(monthsOf('2026-10-20', '2026-12-15'), ['2026-10', '2026-11', '2026-12']);
  assert.equal(monthsOf('2025-01-01', '2026-12-15').length, 6);
});
