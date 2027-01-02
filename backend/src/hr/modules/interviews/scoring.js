// Interview scoring, as in the sample's interview kits (v3). Pure functions: no database.
//
// - Every interview shows two sets: the common questions (asked to everyone) and the position questions (only for the
//   candidate's role family). The interviewer rates what was asked, 1 to 5.
// - Section score = sum(rating x weight) / sum(5 x weight), over the rated questions only.
// - Overall = common x common weight + position x position weight (if only one section is rated, that section).
// - At least `ivMinRated` questions must be rated, else the decision is Incomplete.
// - Advance at `ivAdvance`% or more, Hold from `ivHold`%, else Reject.
// - A must-ask question rated 1 or 2 is a critical concern: never Advance (Hold if the score is high, else Reject).
// - In the Final round, a must-ask question never rated in any round holds the decision ("must-ask pending").
// - Ratings carry across rounds: the candidate's total uses the latest rating of each question from every round.
const { NEXT_STAGE } = require('../../constants');

const RULE_DEFAULTS = { ivAdvance: 75, ivHold: 60, ivMinRated: 6, ivCommonWeight: 40, ivRoleWeight: 60 };
const rulesOf = (settings = {}) => Object.fromEntries(Object.entries(RULE_DEFAULTS).map(([key, fallback]) => [key, Number.isFinite(Number(settings[key])) && settings[key] !== null && settings[key] !== '' ? Number(settings[key]) : fallback]));

const ratingOf = (answers, id) => {
  const rating = Number(answers?.[id]?.rating);
  return Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : 0;
};
const weightOf = (question) => (Number(question.weight) > 0 ? Number(question.weight) : 1);

// One section. answers: { questionId: { rating, note } }
const sectionScore = (questions = [], answers = {}) => {
  let got = 0;
  let max = 0;
  let rated = 0;
  const low = [];
  for (const question of questions) {
    const rating = ratingOf(answers, question.id);
    if (!rating) continue;
    got += rating * weightOf(question);
    max += 5 * weightOf(question);
    rated += 1;
    if (question.mustAsk && rating <= 2) low.push(question);
  }
  return { pct: max ? Math.round((got / max) * 100) : null, rated, low };
};

const DECISION = {
  incomplete: (min) => ({ key: 'incomplete', label: 'Incomplete', tone: '', reason: `Rate at least ${min} questions` }),
  holdCritical: { key: 'hold', label: 'Hold: critical concern', tone: 'warn', reason: 'A must-ask answer was weak. Discuss before moving ahead' },
  rejectCritical: { key: 'reject', label: 'Reject: critical concern', tone: 'bad', reason: 'A must-ask requirement failed' },
  holdMust: (count) => ({ key: 'hold', label: 'Hold: must-ask pending', tone: 'warn', reason: `${count} must-ask question${count === 1 ? '' : 's'} not asked yet` }),
  advance: (round) => ({ key: 'advance', label: 'Advance', tone: 'good', reason: `Move to ${NEXT_STAGE[round] || 'the next step'}` }),
  hold: { key: 'hold', label: 'Hold', tone: 'warn', reason: 'Second look or another interviewer' },
  reject: { key: 'reject', label: 'Reject', tone: 'bad', reason: 'Below the bar' },
};

// kit: { common: [question], role: [question] } (question: { id, competency, mustAsk, weight }).
// seen: the answers counted for "must-ask not asked yet" (the carried-over answers of every round; default `answers`).
const scoreInterview = ({ kit, answers = {}, settings = {}, round = '', seen = null }) => {
  const rules = rulesOf(settings);
  const common = sectionScore(kit.common, answers);
  const role = sectionScore(kit.role, answers);
  const wc = rules.ivCommonWeight;
  const wr = rules.ivRoleWeight;
  let pct = null;
  if (common.pct !== null && role.pct !== null) pct = Math.round((common.pct * wc + role.pct * wr) / ((wc + wr) || 1));
  else pct = common.pct ?? role.pct;
  const rated = common.rated + role.rated;
  const low = [...common.low, ...role.low];
  const asked = seen || answers;
  const mustPending = [...kit.common, ...kit.role].filter((q) => q.mustAsk && !ratingOf(asked, q.id));

  let decision = DECISION.incomplete(rules.ivMinRated);
  if (rated >= rules.ivMinRated && pct !== null) {
    if (low.length) decision = pct >= rules.ivAdvance ? DECISION.holdCritical : DECISION.rejectCritical;
    else if (pct >= rules.ivAdvance) decision = round === 'Final round' && mustPending.length ? DECISION.holdMust(mustPending.length) : DECISION.advance(round);
    else if (pct >= rules.ivHold) decision = DECISION.hold;
    else decision = DECISION.reject;
  }
  return {
    pct, commonPct: common.pct, rolePct: role.pct, rated, ratedCommon: common.rated, ratedRole: role.rated,
    total: kit.common.length + kit.role.length,
    low: low.map((q) => q.id), mustPending: mustPending.map((q) => q.id), decision,
  };
};

// The stage a candidate moves to when the decision is applied (null = no move).
const stageAfter = (decision, round) => {
  if (!decision) return null;
  if (decision.key === 'advance') return NEXT_STAGE[round] || null;
  if (decision.key === 'hold') return 'Hold';
  if (decision.key === 'reject') return 'Rejected';
  return null;
};

// The latest rating of every question across a candidate's scorecards (oldest first in, newest wins).
// Returns { answers: { id: { rating, note } }, from: { id: round } }.
const carriedAnswers = (scorecards = []) => {
  const answers = {};
  const from = {};
  [...scorecards].sort((a, b) => new Date(a.createdAt || a.at || 0) - new Date(b.createdAt || b.at || 0)).forEach((card) => {
    (card.answers || []).forEach((answer) => {
      if (!(Number(answer.rating) >= 1)) return;
      answers[answer.qid] = { rating: Number(answer.rating), note: answer.note || '' };
      from[answer.qid] = card.round;
    });
  });
  return { answers, from };
};

// A candidate's total across every round (as the sample's Rankings): the carried answers scored as a Final round.
const candidateTotal = ({ kit, scorecards = [], settings = {} }) => {
  if (!scorecards.length) return null;
  const sorted = [...scorecards].sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0));
  const last = sorted[sorted.length - 1];
  const { answers } = carriedAnswers(sorted);
  if (!Object.keys(answers).length) {
    return { pct: last.pct ?? null, commonPct: null, rolePct: null, rated: 0, low: [], mustPending: [], decision: last.decision || null, rounds: sorted.length, lastRound: last.round, lastDecision: last.decision || null };
  }
  const score = scoreInterview({ kit, answers, settings, round: 'Final round', seen: answers });
  return { ...score, rounds: sorted.length, lastRound: last.round, lastDecision: last.decision || null };
};

// The round to offer for a candidate at this stage.
const roundForStage = (stage) => {
  if (['Round 1 (HR)', 'Round 2 (Role)', 'Final round'].includes(stage)) return stage;
  if (stage === 'Offer') return 'Final round';
  return 'Round 1 (HR)';
};

module.exports = { RULE_DEFAULTS, rulesOf, sectionScore, scoreInterview, stageAfter, carriedAnswers, candidateTotal, roundForStage };
