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
