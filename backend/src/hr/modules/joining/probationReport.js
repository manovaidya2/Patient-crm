// The probation report: everything recorded about one person during their probation, in one place. The HR Admin
// reads it before confirming (Approvals > View details); HR reads it on Onboarding & TRP > Probation reviews.
// The rules at the top use no database (tested in joining.test.js); buildReport reads.
const HrOnboarding = require('./models/HrOnboarding');
const HrTrp = require('./models/HrTrp');
const HrProbation = require('./models/HrProbation');
const HrTraining = require('./models/HrTraining');
const HrSkillRating = require('./models/HrSkillRating');
const HrPip = require('./models/HrPip');
const HrKpiEntry = require('./models/HrKpiEntry');
const HrFeedback = require('./models/HrFeedback');
const { trpScore, probationInfo, onboardingProgress, kpiValue, kpiAttainment, shiftMonth } = require('./rules');
const { loadLibrary, scoresFor } = require('./service');
const { daysBetween } = require('../../utils/dates');
const AR = require('../attendance/rules');

const CODE_NAMES = { P: 'Present', L: 'Short leave', H: 'Half day', A: 'Absent', V: 'Paid leave', U: 'Unpaid leave', W: 'Weekly off', O: 'Holiday' };
const NOT_FULL_DAY = ['L', 'H', 'A', 'V', 'U'];
const OPEN_PIP = ['Active', 'Extended'];
const PER_NAMES = { d: 'a day', w: 'a week', m: 'a month' };
// What "good" means when confirming (the same lines HR reads on the Probation reviews tab).
const SCORE_NEEDED = 70;
const ATTENDANCE_GOOD = 85;
const avgOf = (numbers) => (numbers.length ? Math.round((numbers.reduce((a, n) => a + n, 0) / numbers.length) * 10) / 10 : null);

// Attendance between two days. marks: Map(day -> mark of attendance/service.marksFor). The % is of the working days
// that are marked (a day nobody marked is counted apart, never as absent).
const periodAttendance = ({ from, to, marks = new Map(), holidays = new Set(), weeklyOff, today }) => {
  const counts = Object.fromEntries(Object.keys(CODE_NAMES).map((code) => [code, 0]));
  const result = { from, to: to > today ? today : to, days: 0, counts, unmarked: 0, attPct: null, punct: null, avgWorkMinutes: null, exceptions: [] };
  if (!from || result.to < from) return result;
  let halfUnpaid = 0;
  const worked = [];
  for (const day of AR.daysFromTo(from, result.to)) {
    result.days += 1;
    const mark = marks.get(day);
    const code = mark?.code || AR.autoCode(day, { holidays, weeklyOff });
    if (!code) { result.unmarked += 1; continue; }
    counts[code] += 1;
    if (code === 'U' && mark?.half) halfUnpaid += 1;
    if (mark?.workMinutes > 0) worked.push(mark.workMinutes);
    if (mark && NOT_FULL_DAY.includes(code)) {
      result.exceptions.push({
        date: day, code, label: `${CODE_NAMES[code]}${mark.half ? ' (half day)' : ''}`, inTime: mark.inTime || '', outTime: mark.outTime || '',
        note: [mark.leaveName, mark.ruleNote, mark.note, mark.regularised?.reason && `Set by ${mark.regularised.byName || 'HR'}: ${mark.regularised.reason}`].filter(Boolean).join(' · '),
      });
    }
  }
  const marked = counts.P + counts.L + counts.H + counts.A + counts.V + counts.U;
  if (marked > 0) result.attPct = Math.round(((counts.P + counts.L + 0.5 * counts.H + counts.V + 0.5 * halfUnpaid) / marked) * 100);
  if (counts.P + counts.L > 0) result.punct = Math.round((counts.P / (counts.P + counts.L)) * 100);
  if (worked.length) result.avgWorkMinutes = Math.round(worked.reduce((a, m) => a + m, 0) / worked.length);
  return result;
};

// The lines the HR Admin checks before confirming: [{ tone: 'good' | 'warn' | 'bad', text }].
const checkPoints = ({ info = {}, reviews = [], trp = null, onboarding = null, attendance = null, score = null, warnings = 0, pipOpen = false, grievancesOpen = 0, today }) => {
  const points = [];
  const add = (tone, text) => points.push({ tone, text });
  const last = reviews[reviews.length - 1];
  if (!reviews.length) add('bad', 'No probation review is recorded yet');
  else {
    const rated = reviews.map((r) => r.rating).filter((r) => r >= 1);
    if (last.recommendation === 'Confirm') add('good', `The day ${last.day} review recommends confirming`);
    else if (last.recommendation === 'Continue') add('warn', `The last review (day ${last.day}) says continue, not confirm`);
    else add('bad', `The last review (day ${last.day}) recommends: ${last.recommendation}`);
    if (rated.length) { const avg = avgOf(rated); add(avg >= 4 ? 'good' : avg >= 3 ? 'warn' : 'bad', `Review rating ${avg} of 5 on average (${rated.length} rated)`); }
  }
  (info.checkpoints || []).filter((c) => !c.done && c.date <= today).forEach((c) => add('warn', `The day ${c.day} review was due ${c.date} and is not done`));
  if (score === null || score === undefined) add('warn', 'No performance score yet: no KPI, attendance or feedback is logged');
  else add(score >= SCORE_NEEDED ? 'good' : 'bad', `Performance score ${score}% (confirming needs ${SCORE_NEEDED}% or more)`);
  if (!attendance || attendance.attPct === null) add('warn', 'No attendance is marked in the probation period');
  else {
    add(attendance.attPct >= ATTENDANCE_GOOD ? 'good' : attendance.attPct >= SCORE_NEEDED ? 'warn' : 'bad', `Attendance ${attendance.attPct}%: ${attendance.counts.A} absent, ${attendance.counts.H} half day, ${attendance.counts.L} short leave, ${attendance.counts.V + attendance.counts.U} on leave`);
    if (attendance.unmarked) add('warn', `${attendance.unmarked} working day${attendance.unmarked === 1 ? ' is' : 's are'} not marked`);
  }
  if (!trp) add('warn', 'No TRP scorecard was filled');
  else if (trp.decision === 'Select') add('good', `TRP: selected${trp.pct !== null ? ` with ${trp.pct}%` : ''}`);
  else if (trp.decision === 'Not selected') add('bad', `TRP: not selected${trp.pct !== null ? ` (${trp.pct}%)` : ''}`);
  else add('warn', trp.decision === 'Extend' ? 'TRP was extended and has no final decision' : 'The TRP decision is still pending');
  if (trp?.failed?.length) add('bad', `Critical TRP criterion rated low: ${trp.failed.join(', ')}`);
  add(warnings ? 'bad' : 'good', warnings ? `${warnings} warning${warnings === 1 ? '' : 's'} given in the probation period` : 'No warning given');
  if (pipOpen) add('bad', 'A performance improvement plan (PIP) is open');
  if (grievancesOpen) add('warn', `${grievancesOpen} open grievance${grievancesOpen === 1 ? '' : 's'} about this person`);
  if (onboarding && !onboarding.complete) add('warn', `Onboarding checklist: ${onboarding.total - onboarding.done} of ${onboarding.total} items still open`);
  return points;
};

const monthsOf = (from, to, most = 6) => {
  const months = [];
  for (let m = to.slice(0, 7); m >= from.slice(0, 7) && months.length < most; m = shiftMonth(m, -1)) months.unshift(m);
  return months;
};

// person: the joined person (utils/person.js) with an HR record. Returns the report.
const buildReport = async ({ person, settings, today }) => {
  const id = person.profileId;
  const AS = require('../attendance/service');
  const HrLeave = require('../attendance/models/HrLeave');
  const { HrGrievance } = require('../policy/models');
  const from = person.joiningDate || '';
  // The probation period: from joining to the confirmation (or today while it runs).
  const to = person.confirmationDate && person.confirmationDate < today ? person.confirmationDate : today;
  const span = from ? { $gte: from, $lte: to } : { $lte: to };
  const [lib, record, ticks, trps, skills, pips, sessions, entries, feedback, leaves, marks, grievancesOpen] = await Promise.all([
    loadLibrary(),
    HrProbation.findOne({ employee: id }).lean(),
    HrOnboarding.findOne({ employee: id }).lean(),
    HrTrp.find({ employee: id }).sort({ createdAt: -1 }).limit(5).lean(),
    HrSkillRating.findOne({ employee: id }).lean(),
    HrPip.find({ employee: id }).sort({ createdAt: -1 }).limit(5).lean(),
    HrTraining.find({ $or: [{ attendees: id }, { forEmployee: id }], status: { $ne: 'Cancelled' } }).sort({ date: 1 }).limit(40).lean(),
    HrKpiEntry.find({ employee: id, date: span }).sort({ date: 1 }).limit(2000).lean(),
    HrFeedback.find({ employee: id, date: span }).sort({ date: 1 }).limit(100).lean(),
    HrLeave.find({ employee: id, to: from ? { $gte: from } : { $lte: to } }).sort({ from: 1 }).limit(60).lean(),
    from ? AS.marksFor([id], from, to) : new Map(),
    HrGrievance.countDocuments({ against: id, status: { $nin: ['Resolved', 'Closed'] } }),
  ]);

  const info = probationInfo(from, record || {}, settings, today);
  const reviews = [...(record?.reviews || [])].sort((a, b) => a.day - b.day || String(a.date).localeCompare(String(b.date)))
    .map((r) => ({ day: r.day, date: r.date, rating: r.rating, recommendation: r.recommendation, note: r.note, byName: r.byName }));

  const trpDoc = trps[0] || null;
  let trp = null;
  if (trpDoc) {
    const ratings = Object.fromEntries((trpDoc.ratings || []).map((r) => [r.key, r.rating]));
    const s = trpScore(lib.trpCrit, ratings, settings);
    trp = {
      start: trpDoc.start, pct: trpDoc.decision ? trpDoc.pctAtDecision ?? s.pct : s.pct, rated: s.rated, total: s.total, failed: s.failed,
      suggestion: trpDoc.suggestionAtDecision || s.suggestion, reason: s.reason, decision: trpDoc.decision, decidedOn: trpDoc.decidedOn, decidedByName: trpDoc.decidedByName,
      decisionNote: trpDoc.decisionNote, notes: trpDoc.notes, earlier: trps.length - 1,
      criteria: lib.trpCrit.map((c) => ({ name: c.name, weight: c.weight, critical: Boolean(c.critical), rating: ratings[c.key] ?? null })),
    };
  }

  const doneBy = new Map((ticks?.done || []).map((d) => [d.key, d]));
  const onboarding = {
    ...onboardingProgress(lib.onbItems, [...doneBy.keys()]),
    items: lib.onbItems.map((item) => ({ phase: item.phase, task: item.task, owner: item.owner === 'mgr' ? 'Manager' : 'HR', done: doneBy.has(item.key), at: doneBy.get(item.key)?.at || null, byName: doneBy.get(item.key)?.byName || '' })),
  };

  const attendance = from ? periodAttendance({ from, to, marks: marks.get(String(id)) || new Map(), holidays: AS.holidaySet(settings), weeklyOff: AS.weeklyOffOf(person, settings), today }) : null;

  // Scores of each month of the period, and each KPI over the whole period.
  const months = from ? monthsOf(from, to) : [to.slice(0, 7)];
  const scores = (await scoresFor([person], months, lib, settings)).get(String(id)) || {};
  const monthly = months.map((month) => ({ month, label: AR.monthLabel(month), overall: scores[month]?.overall ?? null, kpi: scores[month]?.kpi ?? null, att: scores[month]?.att ?? null, fb: scores[month]?.fb ?? null }));
  const scored = [...monthly].reverse().find((m) => m.overall !== null);
  const periodDays = from ? daysBetween(from, to) + 1 : 30;
  const kpis = lib.kpis.filter((k) => k.family === person.roleFamily).map((kpi) => {
    const mine = entries.filter((e) => e.kpiKey === kpi.key);
    const value = kpiValue(kpi, mine.map((e) => e.value));
    return {
      name: kpi.name, unit: kpi.unit || '', target: `${kpi.target}${kpi.unit ? ` ${kpi.unit}` : ''} ${kpi.kind === 'sum' ? PER_NAMES[kpi.per] || '' : 'on average'}`.trim(),
      better: kpi.better === 'lower' ? 'Lower is better' : '', entries: mine.length, lastOn: mine.length ? mine[mine.length - 1].date : '',
      value: value === null ? null : Math.round(value * 100) / 100, kind: kpi.kind === 'sum' ? 'total' : 'average', attainment: kpiAttainment(kpi, value, periodDays),
    };
  });

  const feedbackRows = feedback.map((f) => ({ date: f.date, type: f.type, rating: f.rating, fromName: f.fromName || f.byName, keepDoing: f.keepDoing, improve: f.improve, action: f.action }));
  const warnings = feedback.filter((f) => f.type === 'Warning').length;
  const pipRows = pips.map((p) => ({
    start: p.start, days: p.days, status: p.status, reason: p.reason, goals: p.goals || [], supervisor: p.supervisor, outcome: p.outcome,
    checkins: (p.checkins || []).map((c) => ({ date: c.date, rating: c.rating, progress: c.progress, next: c.next, byName: c.byName })),
  }));
  const pipOpen = pips.some((p) => OPEN_PIP.includes(p.status));

  // Before joining (interview scores, offer) and the letters, policies and grievances, as the Employee 360° shows them.
  const more = [];
  for (const [name, keys] of [['interviews', ['interviews', 'offer']], ['policy', ['letters', 'policies', 'grievances']]]) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const { sections = [] } = await require(`../${name}/summary`).forEmployee(id);
      sections.filter((s) => keys.includes(s.key) && s.rows.length).forEach((s) => more.push({ key: s.key, title: s.key === 'interviews' ? 'Interview scores (before joining)' : s.key === 'offer' ? 'Offer accepted' : s.title, rows: s.rows.map((r) => ({ label: r.label, value: String(r.value ?? ''), sub: r.sub || '', tone: r.tone || '' })) }));
    } catch { /* that module's part is left out */ }
  }

  return {
    today,
    person: { id: person.id, profileId: id, name: person.name, code: person.code, designation: person.designation, department: person.department, roleFamilyName: person.roleFamilyName, status: person.status, joiningDate: from, confirmationDate: person.confirmationDate || '', hasLogin: person.hasLogin, ctc: person.pay?.ctc || 0 },
    probation: { ...info, from, to, probationDays: settings.probationDays, extendedUntil: record?.extendedUntil || '', extendedByName: record?.extendedByName || '', outcome: record?.outcome || '', outcomeOn: record?.outcomeOn || '', outcomeByName: record?.outcomeByName || '' },
    points: checkPoints({ info, reviews, trp, onboarding, attendance, score: scored?.overall ?? null, warnings, pipOpen, grievancesOpen, today }),
    summary: { reviewsDone: reviews.length, reviewsPlanned: info.checkpoints.length, reviewRating: avgOf(reviews.map((r) => r.rating).filter((r) => r >= 1)), trpPct: trp?.pct ?? null, trpDecision: trp?.decision || '', attPct: attendance?.attPct ?? null, score: scored?.overall ?? null, scoreMonth: scored?.label || '', warnings, needs: { score: SCORE_NEEDED, attendance: ATTENDANCE_GOOD } },
    reviews, trp, onboarding, attendance,
    leaves: leaves.map((l) => ({ type: l.typeName || l.type, paid: l.paid !== false, from: l.from, to: l.to, days: l.days, halfDay: Boolean(l.halfDay), status: l.status, reason: l.reason, decidedByName: l.decidedByName })),
    performance: { monthly, kpis, kpiEntries: entries.length },
    feedback: feedbackRows,
    skills: lib.skills.map((skill) => ({ skill, rating: skills?.ratings?.find((x) => x.skill === skill)?.rating ?? null })),
    trainings: sessions.map((s) => ({ topic: s.topic, date: s.date, status: s.status, trainer: s.trainer, avgScore: s.avgScore, attended: (s.attendees || []).some((a) => String(a) === String(id)), forSkill: s.forSkill })),
    pips: pipRows,
    more,
  };
};

module.exports = { periodAttendance, checkPoints, monthsOf, buildReport, SCORE_NEEDED, ATTENDANCE_GOOD };
