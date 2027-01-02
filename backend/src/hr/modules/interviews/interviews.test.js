const test = require('node:test');
const assert = require('node:assert/strict');
const { rulesOf, sectionScore, scoreInterview, stageAfter, carriedAnswers, candidateTotal, roundForStage } = require('./scoring');
const { splitPay, loginOf, systemOfFamily } = require('./offerController');
const LIBRARY = require('./kitLibrary');
const { kitFrom } = require('./kits');

const q = (id, extra = {}) => ({ id, competency: 'C', mustAsk: false, weight: 1, ...extra });
const rate = (map) => Object.fromEntries(Object.entries(map).map(([id, rating]) => [id, { rating, note: '' }]));
// 6 common + 6 position questions; c1 and p1 are must-ask.
const kit = {
  common: [q('c1', { mustAsk: true }), q('c2'), q('c3'), q('c4'), q('c5'), q('c6')],
  role: [q('p1', { mustAsk: true }), q('p2'), q('p3'), q('p4'), q('p5'), q('p6')],
};

test('the sample library is complete', () => {
  assert.equal(LIBRARY.r1.length, 20);
  assert.equal(LIBRARY.fin.length, 8);
  for (const bank of ['counsellor', 'postcounsellor', 'reception', 'clinical', 'medicine', 'accounts', 'marketing', 'manager']) assert.equal(LIBRARY[bank].length, 10, bank);
  for (const bank of ['doctor', 'dispatch', 'hr']) assert.equal(LIBRARY[bank].length, 8, bank);
  assert.equal(LIBRARY.r1[1].crit, true, 'r1_2 is must ask');
  assert.ok(!LIBRARY.r1[0].pl.startsWith('Ask:'), 'probes are stored without the "Ask:" prefix');
  const ids = Object.values(LIBRARY).flat().map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length, 'question ids are unique');
});

test('a candidate kit is the common banks + their family bank', () => {
  const banks = { r1: [q('a')], fin: [q('b')], counsellor: [q('x'), q('y')], other: [] };
  assert.deepEqual(kitFrom(banks, 'counsellor').common.map((x) => x.id), ['a', 'b']);
  assert.equal(kitFrom(banks, 'counsellor').role.length, 2);
  assert.equal(kitFrom(banks, 'nonsense').roleFamily, 'other');
  assert.equal(kitFrom(banks, 'other').role.length, 0);
});

test('rules: defaults, and settings win', () => {
  assert.deepEqual(rulesOf({}), { ivAdvance: 75, ivHold: 60, ivMinRated: 6, ivCommonWeight: 40, ivRoleWeight: 60 });
  assert.equal(rulesOf({ ivAdvance: 80, ivHold: 0 }).ivAdvance, 80);
  assert.equal(rulesOf({ ivHold: 0 }).ivHold, 0);
});

test('section score = sum(rating x weight) / sum(5 x weight) over rated questions', () => {
  assert.deepEqual(sectionScore([q('a'), q('b')], {}), { pct: null, rated: 0, low: [] });
  assert.equal(sectionScore([q('a'), q('b'), q('c')], rate({ a: 5, b: 3 })).pct, 80);
  assert.equal(sectionScore([q('a', { weight: 2 }), q('b')], rate({ a: 5, b: 2 })).pct, 80, '(10+2)/(10+5)');
  assert.deepEqual(sectionScore([q('a', { mustAsk: true })], rate({ a: 2 })).low.map((x) => x.id), ['a']);
});

test('overall = common 40% + position 60%; one section alone is the score', () => {
  const both = scoreInterview({ kit, answers: rate({ c1: 5, c2: 5, c3: 5, p1: 3, p2: 3, p3: 3 }), round: 'Round 1 (HR)' });
  assert.equal(both.commonPct, 100);
  assert.equal(both.rolePct, 60);
  assert.equal(both.pct, 76);
  const common = scoreInterview({ kit, answers: rate({ c1: 4, c2: 4, c3: 4, c4: 4, c5: 4, c6: 4 }), round: 'Round 1 (HR)' });
  assert.equal(common.pct, 80);
  assert.equal(common.rolePct, null);
});

test('decisions: incomplete, advance, hold, reject', () => {
  assert.equal(scoreInterview({ kit, answers: rate({ c2: 5, c3: 5 }), round: 'Round 1 (HR)' }).decision.label, 'Incomplete');
  const adv = scoreInterview({ kit, answers: rate({ c1: 4, c2: 4, c3: 4, c4: 4, c5: 4, c6: 4 }), round: 'Round 1 (HR)' });
  assert.equal(adv.decision.label, 'Advance');
  assert.equal(adv.decision.reason, 'Move to Round 2 (Role)');
  assert.equal(scoreInterview({ kit, answers: rate({ c1: 3, c2: 4, c3: 3, c4: 3, c5: 4, c6: 3 }), round: 'Round 1 (HR)' }).decision.label, 'Hold');
  assert.equal(scoreInterview({ kit, answers: rate({ c1: 3, c2: 2, c3: 3, c4: 3, c5: 2, c6: 3 }), round: 'Round 1 (HR)' }).decision.label, 'Reject');
  assert.equal(scoreInterview({ kit, answers: rate({ c1: 4, c2: 4, c3: 4, c4: 4, c5: 4, c6: 4 }), round: 'Round 1 (HR)', settings: { ivMinRated: 7 } }).decision.label, 'Incomplete');
});

test('a must-ask rated 1 or 2 never advances', () => {
  const high = scoreInterview({ kit, answers: rate({ c1: 2, c2: 5, c3: 5, c4: 5, c5: 5, c6: 5 }), round: 'Round 1 (HR)' });
  assert.equal(high.pct, 90, '(2 + 5 x 5) / 30');
  assert.equal(high.decision.label, 'Hold: critical concern');
  assert.deepEqual(high.low, ['c1']);
  assert.equal(scoreInterview({ kit, answers: rate({ c1: 1, c2: 3, c3: 4, c4: 4, c5: 4, c6: 3 }), round: 'Round 1 (HR)' }).decision.label, 'Reject: critical concern');
});

test('final round: a must-ask never asked in any round holds the offer', () => {
  const answers = rate({ c1: 5, c2: 5, c3: 5, c4: 5, c5: 5, c6: 5 });
  const held = scoreInterview({ kit, answers, round: 'Final round' });
  assert.equal(held.decision.label, 'Hold: must-ask pending');
  assert.deepEqual(held.mustPending, ['p1']);
  const seen = { ...answers, ...rate({ p1: 4 }) };
  const ok = scoreInterview({ kit, answers, round: 'Final round', seen });
  assert.equal(ok.decision.label, 'Advance');
  assert.equal(ok.decision.reason, 'Move to Offer');
  assert.equal(scoreInterview({ kit, answers, round: 'Round 1 (HR)' }).decision.label, 'Advance', 'only the final round waits for must-ask questions');
});

test('applying a decision moves the candidate', () => {
  assert.equal(stageAfter({ key: 'advance' }, 'Round 1 (HR)'), 'Round 2 (Role)');
  assert.equal(stageAfter({ key: 'advance' }, 'Trial or task'), 'Final round');
  assert.equal(stageAfter({ key: 'advance' }, 'Final round'), 'Offer');
  assert.equal(stageAfter({ key: 'hold' }, 'Round 2 (Role)'), 'Hold');
  assert.equal(stageAfter({ key: 'reject' }, 'Round 2 (Role)'), 'Rejected');
  assert.equal(stageAfter({ key: 'incomplete' }, 'Round 2 (Role)'), null);
});

test('ratings carry across rounds: the latest rating of each question wins', () => {
  const cards = [
    { round: 'Round 2 (Role)', createdAt: '2026-12-02', answers: [{ qid: 'c1', rating: 4 }] },
    { round: 'Round 1 (HR)', createdAt: '2026-12-01', answers: [{ qid: 'c1', rating: 2 }, { qid: 'c2', rating: 5 }] },
  ];
  const { answers, from } = carriedAnswers(cards);
  assert.equal(answers.c1.rating, 4);
  assert.equal(from.c1, 'Round 2 (Role)');
  assert.equal(answers.c2.rating, 5);
  const total = candidateTotal({ kit, scorecards: cards });
  assert.equal(total.rounds, 2);
  assert.equal(total.lastRound, 'Round 2 (Role)');
  assert.equal(total.pct, 90);
  assert.equal(candidateTotal({ kit, scorecards: [] }), null);
});

test('round offered for a stage', () => {
  assert.equal(roundForStage('New'), 'Round 1 (HR)');
  assert.equal(roundForStage('Pre-form done'), 'Round 1 (HR)');
  assert.equal(roundForStage('Round 2 (Role)'), 'Round 2 (Role)');
  assert.equal(roundForStage('Offer'), 'Final round');
});

test('hiring: pay split, system and login of the job', () => {
  assert.deepEqual(splitPay(25000), { ctc: 25000, basic: 15000, hra: 6250, allowance: 3750 });
  assert.deepEqual(splitPay(12345), { ctc: 12345, basic: 7407, hra: 3086, allowance: 1852 });
  assert.equal(systemOfFamily('hr'), 'hr');
  assert.equal(systemOfFamily('counsellor'), 'sales', 'a Sales job belongs to the Sales system');
  assert.equal(systemOfFamily('reception'), 'operation');
  assert.equal(systemOfFamily('accounts'), 'operation', 'a job without a login stays with Operation');
  assert.deepEqual({ where: loginOf('counsellor').where, by: loginOf('counsellor').by, ownerOnly: loginOf('counsellor').ownerOnly }, { where: 'Sales > Team & Access', by: 'Super Admin', ownerOnly: true });
  assert.deepEqual({ where: loginOf('reception').where, ownerOnly: loginOf('reception').ownerOnly }, { where: 'Operation > Team Members', ownerOnly: false });
  assert.equal(loginOf('hr').where, 'HR > Roles & Access');
  assert.equal(loginOf('counsellor').role, 'sales_team');
  assert.equal(loginOf('hr').role, 'hr_staff');
  assert.equal(loginOf('accounts'), null);
  assert.equal(loginOf('other'), null);
});
