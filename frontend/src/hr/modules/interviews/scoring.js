// The live score on the conduct screen: the same rules as the server (backend/src/hr/modules/interviews/scoring.js),
// which works the score out again when the scorecard is saved.
const NEXT_STAGE = { 'Round 1 (HR)': 'Round 2 (Role)', 'Round 2 (Role)': 'Final round', 'Trial or task': 'Final round', 'Final round': 'Offer' };

const ratingOf = (answers, id) => {
  const rating = Number(answers?.[id]?.rating);
  return Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : 0;
};
const weightOf = (q) => (Number(q.weight) > 0 ? Number(q.weight) : 1);

export const sectionScore = (questions = [], answers = {}) => {
  let got = 0;
  let max = 0;
  let rated = 0;
  const low = [];
  questions.forEach((q) => {
    const rating = ratingOf(answers, q.id);
    if (!rating) return;
    got += rating * weightOf(q);
    max += 5 * weightOf(q);
    rated += 1;
    if (q.mustAsk && rating <= 2) low.push(q);
  });
  return { pct: max ? Math.round((got / max) * 100) : null, rated, low };
};

export function scoreInterview({ kit, answers = {}, rules, round = '', seen = null }) {
  const common = sectionScore(kit.common, answers);
  const role = sectionScore(kit.role, answers);
  const wc = Number(rules.ivCommonWeight);
  const wr = Number(rules.ivRoleWeight);
  const pct = common.pct !== null && role.pct !== null ? Math.round((common.pct * wc + role.pct * wr) / ((wc + wr) || 1)) : (common.pct ?? role.pct);
  const rated = common.rated + role.rated;
  const low = [...common.low, ...role.low];
  const asked = seen || answers;
  const mustPending = [...kit.common, ...kit.role].filter((q) => q.mustAsk && !ratingOf(asked, q.id));
  let decision = { key: 'incomplete', label: 'Incomplete', tone: '', reason: `Rate at least ${rules.ivMinRated} questions` };
  if (rated >= rules.ivMinRated && pct !== null) {
    if (low.length) decision = pct >= rules.ivAdvance
      ? { key: 'hold', label: 'Hold: critical concern', tone: 'warn', reason: 'A must-ask answer was weak. Discuss before moving ahead' }
      : { key: 'reject', label: 'Reject: critical concern', tone: 'bad', reason: 'A must-ask requirement failed' };
    else if (pct >= rules.ivAdvance) decision = round === 'Final round' && mustPending.length
      ? { key: 'hold', label: 'Hold: must-ask pending', tone: 'warn', reason: `${mustPending.length} must-ask question${mustPending.length === 1 ? '' : 's'} not asked yet` }
      : { key: 'advance', label: 'Advance', tone: 'good', reason: `Move to ${NEXT_STAGE[round] || 'the next step'}` };
    else if (pct >= rules.ivHold) decision = { key: 'hold', label: 'Hold', tone: 'warn', reason: 'Second look or another interviewer' };
    else decision = { key: 'reject', label: 'Reject', tone: 'bad', reason: 'Below the bar' };
  }
  return { pct, commonPct: common.pct, rolePct: role.pct, rated, ratedCommon: common.rated, ratedRole: role.rated, total: kit.common.length + kit.role.length, low, mustPending, decision };
}

export const stageAfter = (decision, round) => {
  if (decision?.key === 'advance') return NEXT_STAGE[round] || null;
  if (decision?.key === 'hold') return 'Hold';
  if (decision?.key === 'reject') return 'Rejected';
  return null;
};
export const roundForStage = (stage) => {
  if (['Round 1 (HR)', 'Round 2 (Role)', 'Final round'].includes(stage)) return stage;
  if (stage === 'Offer') return 'Final round';
  return 'Round 1 (HR)';
};
