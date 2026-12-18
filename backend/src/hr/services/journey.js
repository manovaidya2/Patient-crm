// The journey bars on top of the HR pages, and the shared lists every module feeds (approvals, today's inbox,
// Employee 360°). Each module answers through its modules/<name>/summary.js; a module that fails is left out.
const MODULES = ['intake', 'interviews', 'joining', 'attendance', 'policy', 'ops'];
const summaries = () => MODULES.map((name) => { try { return { name, ...require(`../modules/${name}/summary`) }; } catch { return { name }; } });

const safely = async (fn, fallback, args) => { try { return (fn && (await fn(args))) || fallback; } catch (error) { console.error('HR summary failed:', error.message); return fallback; } };
const collect = async (key, args, fallback) => Promise.all(summaries().map((s) => safely(s[key], fallback, args)));

// All journey counts in one object. Keys each module fills:
//  intake:     openPositions, toApprove, livePosts, notPosted, activeCandidates, followUpsDue
//  interviews: interviewsScheduled, interviewsNotMarked, openOffers, offersToConvert
//  joining:    inTrpOrProbation, trpDecisions, onboardingOpen, onPip, trainingPlanned, skillGaps
//  attendance: markedToday, expectedToday, leaveWaiting, payrollMonth, payrollStatus
//  policy:     openExits, exitsToAcknowledge
const journeyCounts = async (args) => Object.assign({}, ...(await collect('journey', args, {})));

const n = (value) => Number(value || 0);
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const stepsOf = (kind, c, people) => {
  if (kind === 'hire') {
    return { title: 'Hiring journey', steps: [
      { key: 'manpower', label: 'Need', sub: `${n(c.openPositions)} open`, warn: c.toApprove ? `${c.toApprove} to approve` : '' },
      { key: 'posts', label: 'Post', sub: `${n(c.livePosts)} live`, warn: c.notPosted ? `${c.notPosted} not posted` : '' },
      { key: 'candidates', label: 'Candidates', sub: `${n(c.activeCandidates)} active`, warn: c.followUpsDue ? plural(c.followUpsDue, 'follow-up') : '' },
      { key: 'interviews', label: 'Interview', sub: `${n(c.interviewsScheduled)} scheduled`, warn: c.interviewsNotMarked ? `${c.interviewsNotMarked} not marked` : '' },
      { key: 'offers', label: 'Offer', sub: `${n(c.openOffers)} open`, warn: c.offersToConvert ? `${c.offersToConvert} to convert` : '' },
      { key: 'onboarding', label: 'Join & TRP', sub: `${n(c.inTrpOrProbation)} in TRP or probation`, warn: c.trpDecisions ? plural(c.trpDecisions, 'decision') : '' },
      { key: 'employees', label: 'Employee', sub: `${people.active} active`, warn: '' },
    ] };
  }
  return { title: 'Employee journey', steps: [
    { key: 'onboarding', label: 'Onboard', sub: `${n(c.onboardingOpen)} in progress`, warn: '' },
    { key: 'employees', label: 'Profile & documents', sub: plural(people.active, 'person').replace('persons', 'people'), warn: people.docsPending ? `${people.docsPending} docs pending` : '' },
    { key: 'attendance', label: 'Attendance', sub: `${n(c.markedToday)}/${n(c.expectedToday)} marked today`, warn: c.leaveWaiting ? `${c.leaveWaiting} leave waiting` : '' },
    { key: 'payroll', label: 'Payroll', sub: `${c.payrollMonth || ''}${c.payrollStatus ? ` · ${c.payrollStatus}` : ''}` || 'This month', warn: '' },
    { key: 'performance', label: 'Performance', sub: c.onPip ? `${c.onPip} on PIP` : 'Scores and growth', warn: '' },
    { key: 'training', label: 'Training', sub: `${n(c.trainingPlanned)} planned`, warn: c.skillGaps ? plural(c.skillGaps, 'skill gap') : '' },
    { key: 'exits', label: 'Exit', sub: `${n(c.openExits)} open`, warn: c.exitsToAcknowledge ? 'acknowledge now' : '' },
  ] };
};

module.exports = { MODULES, journeyCounts, stepsOf, collect };
