// What the joining module tells the shared HR pages (HR Dashboard, Owner Control Room, journey bars, Employee 360°).
// Nothing here throws for missing data (services/journey.js also guards every call).
const HrOnboarding = require('./models/HrOnboarding');
const HrTrp = require('./models/HrTrp');
const HrProbation = require('./models/HrProbation');
const HrTraining = require('./models/HrTraining');
const HrSkillRating = require('./models/HrSkillRating');
const HrPip = require('./models/HrPip');
const HrIncrement = require('./models/HrIncrement');
const HrPerfDecision = require('./models/HrPerfDecision');
const { loadSettings } = require('../../services/people');
const { today: todayOf, addDays } = require('../../utils/dates');
const { probationInfo, onboardingProgress, trpScore } = require('./rules');
const { loadLibrary, peopleIndex, isJoiner, growthFor } = require('./service');

const PAGE = '/admin/hr';
const OPEN_PIP = ['Active', 'Extended'];
const argsOf = async (args = {}) => ({ today: args.today || todayOf(), settings: args.settings || await loadSettings() });
const notExited = (p) => p && !p.excluded && p.status !== 'exited';

const journey = async (args) => {
  const { today, settings } = await argsOf(args);
  const [lib, { all, byProfile }] = await Promise.all([loadLibrary(), peopleIndex(settings)]);
  const [trps, ticks, pips, planned, ratings] = await Promise.all([
    HrTrp.find({ decision: { $in: ['', 'Extend'] } }).select('employee').lean(),
    HrOnboarding.find({}).select('employee done.key').lean(),
    HrPip.countDocuments({ status: { $in: OPEN_PIP } }),
    HrTraining.countDocuments({ status: 'Planned' }),
    HrSkillRating.find({}).select('employee ratings').lean(),
  ]);
  const openTrp = trps.filter((t) => notExited(byProfile.get(String(t.employee))));
  const inTrpOrProbation = new Set([...openTrp.map((t) => String(t.employee)), ...all.filter((p) => p.profileId && notExited(p) && p.status === 'probation').map((p) => p.profileId)]);
  const doneBy = new Map(ticks.map((t) => [String(t.employee), t.done.map((d) => d.key)]));
  const onboardingOpen = all.filter((p) => isJoiner(p, today) && !onboardingProgress(lib.onbItems, doneBy.get(p.profileId) || []).complete).length;
  const skillGaps = ratings.filter((r) => notExited(byProfile.get(String(r.employee)))).reduce((a, r) => a + r.ratings.filter((x) => x.rating <= 2).length, 0);
  return { inTrpOrProbation: inTrpOrProbation.size, trpDecisions: openTrp.length, onboardingOpen, onPip: pips, trainingPlanned: planned, skillGaps };
};

const approvals = async (args) => {
  const { today, settings } = await argsOf(args);
  const lib = await loadLibrary();
  const { all, byProfile } = await peopleIndex(settings);
  const list = [];
  // Probation confirmations: probation ends within 7 days (or has ended), or the last review recommends confirming.
  const probationers = all.filter((p) => p.profileId && notExited(p) && p.status === 'probation');
  const records = new Map((await HrProbation.find({ employee: { $in: probationers.map((p) => p.profileId) } }).lean()).map((r) => [String(r.employee), r]));
  probationers.forEach((p) => {
    const record = records.get(p.profileId) || {};
    const info = probationInfo(p.joiningDate, record, settings, today);
    const last = (record.reviews || [])[(record.reviews || []).length - 1];
    const recommended = last?.recommendation === 'Confirm';
    if (!recommended && !(info.ends && info.ends <= addDays(today, 7))) return;
    list.push({
      kind: 'probation', id: p.profileId, title: `Confirm probation: ${p.name}`,
      detail: recommended ? `Day ${last.day} review recommends confirming${last.note ? `: ${last.note}` : ''}` : `Probation ${info.ends < today ? 'ended' : 'ends'} ${info.ends}`,
      link: `${PAGE}/onboarding?tab=probation`, approvePath: `/hr/joining/probation/${p.id}/confirm`, rejectPath: `/hr/joining/probation/${p.id}/extend`,
      // The full probation report, read when the HR Admin opens "View details".
      reportPath: `/hr/joining/probation/${p.id}/report`,
    });
  });
  // Salary changes proposed by HR.
  (await HrIncrement.find({ status: 'Proposed' }).lean()).forEach((i) => {
    const p = byProfile.get(String(i.employee));
    if (!notExited(p)) return;
    list.push({ kind: 'increment', id: String(i._id), title: `Salary change: ${p.name}`, detail: `₹${i.fromCtc.toLocaleString('en-IN')} → ₹${i.toCtc.toLocaleString('en-IN')} from ${i.effectiveFrom}. ${i.reason}`, link: `${PAGE}/performance?tab=increments`, approvePath: `/hr/joining/performance/increments/${i._id}/approve`, rejectPath: `/hr/joining/performance/increments/${i._id}/reject` });
  });
  // Increment reviews and performance concerns from the growth view (unless set aside this month).
  const working = all.filter((p) => p.profileId && notExited(p));
  const month = today.slice(0, 7);
  const [growth, dismissed, pending] = await Promise.all([
    growthFor(working, month, lib, settings, today),
    HrPerfDecision.find({ month }).select('employee kind').lean(),
    HrIncrement.find({ status: 'Proposed' }).select('employee').lean(),
  ]);
  const setAside = new Set(dismissed.map((d) => `${d.employee}|${d.kind}`));
  const hasProposal = new Set(pending.map((x) => String(x.employee)));
  working.forEach((p) => {
    const rec = growth.get(p.profileId)?.recommendation;
    if (!rec) return;
    if (rec.label === 'Increment review now' && !setAside.has(`${p.profileId}|increment_review`) && !hasProposal.has(p.profileId)) {
      list.push({ kind: 'increment', id: p.profileId, title: `Increment review: ${p.name}`, detail: rec.reason, link: `${PAGE}/performance?tab=increments`, rejectPath: `/hr/joining/performance/reviews/increment/${p.id}/dismiss` });
    }
    if (rec.label === 'Consider a PIP' && !setAside.has(`${p.profileId}|pip_concern`)) {
      list.push({ kind: 'pip', id: p.profileId, title: `Performance concern: ${p.name}`, detail: `${rec.reason}. Approve to start a ${settings.pipDays}-day PIP.`, link: `${PAGE}/performance?tab=scores`, approvePath: `/hr/joining/performance/concerns/${p.id}/approve`, rejectPath: `/hr/joining/performance/reviews/concern/${p.id}/dismiss` });
    }
  });
  return list;
};

const inbox = async (args) => {
  const { today, settings } = await argsOf(args);
  const { all, byProfile } = await peopleIndex(settings);
  const items = [];
  const [trps, pips] = await Promise.all([HrTrp.find({ decision: { $in: ['', 'Extend'] } }).select('employee decision').lean(), HrPip.find({ status: { $in: OPEN_PIP } }).select('employee checkins.date start').lean()]);
  trps.forEach((t) => { const p = byProfile.get(String(t.employee)); if (notExited(p)) items.push({ tone: 'warn', text: `TRP decision pending for ${p.name}${t.decision === 'Extend' ? ' (extended)' : ''}`, link: `${PAGE}/onboarding?tab=trp` }); });
  const probationers = all.filter((p) => p.profileId && notExited(p) && p.status === 'probation');
  const records = new Map((await HrProbation.find({ employee: { $in: probationers.map((p) => p.profileId) } }).lean()).map((r) => [String(r.employee), r]));
  probationers.forEach((p) => {
    const info = probationInfo(p.joiningDate, records.get(p.profileId) || {}, settings, today);
    if (info.next && info.next.date <= addDays(today, 14)) items.push({ tone: info.overdue ? 'bad' : 'warn', text: `Day ${info.next.day} probation review for ${p.name} ${info.overdue ? 'overdue' : `due ${info.next.date}`}`, link: `${PAGE}/onboarding?tab=probation` });
  });
  all.filter((p) => p.profileId && notExited(p) && p.joiningDate && p.joiningDate >= today && p.joiningDate <= addDays(today, 7))
    .forEach((p) => items.push({ tone: 'info', text: `${p.name} joins ${p.joiningDate}: onboarding checklist`, link: `${PAGE}/onboarding?tab=checklist&person=${p.id}` }));
  pips.forEach((pip) => {
    const p = byProfile.get(String(pip.employee));
    const last = (pip.checkins || []).map((c) => c.date).sort().pop();
    if (notExited(p) && (!last || last <= addDays(today, -7)) && pip.start <= addDays(today, -7)) items.push({ tone: 'warn', text: `PIP check-in due for ${p.name}`, link: `${PAGE}/performance?tab=pip` });
  });
  return items;
};

// Employee 360°: this person's joining, TRP, probation, training and performance.
const forEmployee = async (profileId) => {
  if (!profileId) return { sections: [] };
  const settings = await loadSettings();
  const day = todayOf();
  const [lib, { byProfile }] = await Promise.all([loadLibrary(), peopleIndex(settings)]);
  const person = byProfile.get(String(profileId));
  if (!person) return { sections: [] };
  const [ticks, trp, probation, sessions, skills, pip] = await Promise.all([
    HrOnboarding.findOne({ employee: profileId }).lean(),
    HrTrp.findOne({ employee: profileId }).sort({ createdAt: -1 }).lean(),
    HrProbation.findOne({ employee: profileId }).lean(),
    HrTraining.find({ attendees: profileId }).sort({ date: -1 }).limit(10).lean(),
    HrSkillRating.findOne({ employee: profileId }).lean(),
    HrPip.findOne({ employee: profileId }).sort({ createdAt: -1 }).lean(),
  ]);
  const progress = onboardingProgress(lib.onbItems, (ticks?.done || []).map((d) => d.key));
  const growth = (await growthFor([person], day.slice(0, 7), lib, settings, day)).get(String(profileId));
  const score = growth?.current;
  const trpS = trp ? trpScore(lib.trpCrit, Object.fromEntries((trp.ratings || []).map((r) => [r.key, r.rating])), settings) : null;
  const prob = person.status === 'probation' ? probationInfo(person.joiningDate, probation || {}, settings, day) : null;
  const pct = (v) => (v === null || v === undefined ? 'No data' : `${v}%`);
  return {
    sections: [
      { key: 'joining', title: 'Joining', link: `${PAGE}/onboarding`, rows: [
        { label: 'Onboarding', value: `${progress.done} of ${progress.total} done`, tone: progress.complete ? 'good' : progress.done ? 'warn' : '' },
        { label: 'TRP', value: trp ? (trp.decision || 'Decision pending') : 'No TRP', sub: trpS?.pct !== null && trpS?.pct !== undefined ? `Score ${trp.pctAtDecision ?? trpS.pct}%` : '', tone: trp?.decision === 'Select' ? 'good' : trp?.decision === 'Not selected' ? 'bad' : trp ? 'warn' : '' },
        { label: 'Probation', value: prob ? `Day ${prob.day}, ends ${prob.ends}` : person.confirmationDate ? `Confirmed ${person.confirmationDate}` : probation?.outcome || 'Not on probation', sub: prob?.next ? `Next review: day ${prob.next.day} (${prob.next.date})` : '', tone: prob?.overdue ? 'bad' : '' },
      ] },
      { key: 'performance', title: 'Performance', link: `${PAGE}/performance`, rows: [
        { label: 'Score this month', value: pct(score?.overall), sub: `KPIs ${pct(score?.kpi)} · Attendance ${pct(score?.att)} · Feedback ${pct(score?.fb)}`, tone: score?.overall >= 85 ? 'good' : score?.overall >= 65 ? 'warn' : score?.overall !== null && score?.overall !== undefined ? 'bad' : '' },
        { label: 'Growth', value: growth?.recommendation?.label || 'Not enough data yet', sub: growth?.recommendation?.reason || '', tone: growth?.recommendation?.tone || '' },
        { label: 'PIP', value: pip ? `${pip.status} (from ${pip.start})` : 'None', sub: pip?.reason || '', tone: pip && OPEN_PIP.includes(pip.status) ? 'warn' : '' },
      ] },
      { key: 'training', title: 'Training and skills', link: `${PAGE}/training`, rows: [
        { label: 'Trainings', value: sessions.length ? sessions.map((s) => `${s.topic} (${s.status})`).join(', ') : 'None yet' },
        ...lib.skills.map((skill) => { const r = skills?.ratings?.find((x) => x.skill === skill)?.rating; return { label: skill, value: r ? `${r} / 5` : 'Not rated', tone: r && r <= 2 ? 'bad' : r >= 4 ? 'good' : '' }; }),
      ] },
    ],
  };
};

// Today's numbers for the HR Dashboard.
const today = async (args) => {
  const counts = await journey(args);
  return { trpDecisions: counts.trpDecisions, onboardingOpen: counts.onboardingOpen, onPip: counts.onPip };
};

// HR Analytics: how many TRPs end in Select.
const analytics = async () => {
  const decided = await HrTrp.find({ decision: { $in: ['Select', 'Not selected'] } }).select('decision').lean();
  const selected = decided.filter((t) => t.decision === 'Select').length;
  return { trpDecided: decided.length, trpSelectionRate: decided.length ? Math.round((selected / decided.length) * 100) : null };
};

// Sidebar count of the HR login on Onboarding & TRP: people on probation, and people who joined but whose login is
// not made yet (only jobs that have a login). Someone who is both is counted once.
const navCounts = async (args) => {
  const HrEmployee = require('../../models/HrEmployee');
  const { ROLE_FAMILIES } = require('../../constants');
  const { settings } = await argsOf(args);
  const withLogin = ROLE_FAMILIES.filter((f) => f.login).map((f) => f.key);
  const [{ all, byProfile }, loginless] = await Promise.all([
    peopleIndex(settings),
    HrEmployee.find({ user: null, status: { $ne: 'exited' }, roleFamily: { $in: withLogin }, 'loginRequest.state': { $ne: 'dismissed' } }).select('_id').lean(),
  ]);
  const probation = all.filter((p) => p.profileId && notExited(p) && p.status === 'probation').map((p) => String(p.profileId));
  const noLogin = loginless.map((e) => String(e._id)).filter((id) => notExited(byProfile.get(id)));
  const parts = [probation.length && `${probation.length} on probation`, noLogin.length && `${noLogin.length} joined, login not made`].filter(Boolean);
  return { onboarding: { n: new Set([...probation, ...noLogin]).size, hint: parts.join(' · ') } };
};

module.exports = { navCounts, journey, approvals, inbox, forEmployee, today, analytics };
