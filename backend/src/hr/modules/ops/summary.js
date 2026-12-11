// What the ops module tells the shared HR pages (HR Dashboard, Owner Control Room, Employee 360°). Team-level:
// the HR team's checklists today, floor rounds, surprise checks, end-of-day reports and spot checks waiting.
const { today: todayOf } = require('../../utils/dates');
const { loadSettings } = require('../../services/people');
const { HrOpsTick, HrOpsEod } = require('./models/tasks');
const { HrRound, HrRoundIssue, HrPing } = require('./models/rounds');
const S = require('./service');
const R = require('./rules');

const ROUNDS_LINK = '/admin/hr/rounds';
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : null);

// The HR team today: daily checklist, rounds, surprise checks, reports.
const teamToday = async ({ today: day = todayOf(), settings } = {}) => {
  const s = settings || await loadSettings();
  const config = await S.loadConfig();
  // A past day is over: its rounds and checks are counted for the whole day.
  const nowMin = day === todayOf() ? R.minutesNow() : null;
  const working = R.isWorkingDay(day, s);
  const logins = await S.hrLogins();
  let checklistDone = 0; let checklistTotal = 0;
  if (working) {
    for (const member of logins) {
      const tasks = (await S.tasksFor(member.level)).filter((t) => t.freq === 'd');
      const evidence = await S.evidenceFor({ userId: member.id, from: day, to: day, settings: s, config, now: day, nowMin });
      checklistTotal += tasks.length;
      checklistDone += tasks.filter((t) => evidence.isDone(t, day)).length;
    }
  }
  const [minutes, pingDocs, eods] = await Promise.all([S.roundMinutesByDay(day, day), HrPing.find({ day }).select('slot answeredMinute').lean(), HrOpsEod.find({ day }).distinct('user')]);
  const rounds = working ? S.roundsOfDay(day, s, minutes[day], nowMin) : null;
  const pings = S.pingsOfDay(day, s, config.secret, Object.fromEntries(pingDocs.map((p) => [p.slot, p.answeredMinute])), nowMin);
  const answered = pings.filter((p) => p.state === 'answered').length;
  const missed = pings.filter((p) => p.state === 'missed').length;
  return {
    day, working, logins, config, rounds, pings, nowMin,
    checklistDone, checklistTotal,
    roundsPercent: rounds && rounds.done + rounds.missed ? pct(rounds.done, rounds.done + rounds.missed) : null,
    checksPercent: answered + missed ? pct(answered, answered + missed) : null,
    eodSubmitted: logins.length > 0 && logins.every((l) => eods.some((u) => String(u) === l.id)),
  };
};

// HR Dashboard tiles.
const today = async (args = {}) => {
  const t = await teamToday(args);
  return { checklistDone: t.checklistDone, checklistTotal: t.checklistTotal, roundsPercent: t.roundsPercent, callTarget: t.config.callTarget };
};

// Owner Control Room: "HR discipline today".
const discipline = async (args = {}) => {
  const t = await teamToday(args);
  // Proof of work was taken out (2026-12-11): nothing waits for a spot check.
  const proofsWaiting = 0;
  return { checklistDone: t.checklistDone, checklistTotal: t.checklistTotal, roundsPercent: t.roundsPercent, checksPercent: t.checksPercent, eodSubmitted: t.eodSubmitted, proofsWaiting };
};

// Work due today.
const inbox = async (args = {}) => {
  const t = await teamToday(args);
  const items = [];
  const active = t.pings.find((p) => p.state === 'active');
  if (active && args.level !== 'owner') items.push({ tone: 'bad', text: `Surprise doctor check: answer by ${R.clockText(active.minute + R.PING_ANSWER_MINUTES)}`, link: ROUNDS_LINK });
  if (t.rounds) {
    if (t.rounds.missed) items.push({ tone: 'bad', text: `${t.rounds.missed} floor round${t.rounds.missed === 1 ? '' : 's'} missed today`, link: ROUNDS_LINK });
    const due = t.rounds.slots.find((x) => x.state === 'due');
    if (due) items.push({ tone: 'warn', text: `Floor round due now (${due.time})`, link: ROUNDS_LINK });
  }
  const missedPings = t.pings.filter((p) => p.state === 'missed').length;
  if (missedPings) items.push({ tone: 'bad', text: `${missedPings} surprise check${missedPings === 1 ? '' : 's'} missed today`, link: `${ROUNDS_LINK}?tab=checks` });
  const overdue = await HrRoundIssue.countDocuments({ status: 'Open', day: { $lt: t.day } });
  if (overdue) items.push({ tone: 'warn', text: `${overdue} floor issue${overdue === 1 ? '' : 's'} from earlier days still open`, link: `${ROUNDS_LINK}?tab=issues` });
  if (t.working && t.checklistTotal && t.nowMin >= 17 * 60 && t.checklistDone < t.checklistTotal) items.push({ tone: 'info', text: `HR checklist: ${t.checklistDone} of ${t.checklistTotal} daily tasks done`, link: '/admin/hr/my-day' });
  return items;
};

// Floor issues this person was responsible for, and the live questions asked to them on rounds.
const forEmployee = async (profileId) => {
  const [issues, rounds] = await Promise.all([
    HrRoundIssue.find({ responsible: profileId }).sort({ day: -1 }).limit(20).lean(),
    HrRound.find({ status: 'saved', 'checks.person': profileId }).sort({ day: -1 }).limit(20).select('day savedMinute byName checks').lean(),
  ]);
  return {
    floorIssues: issues.map((i) => ({ id: String(i._id), day: i.day, time: i.time, area: i.area, what: i.what, fixBy: i.fixBy, status: i.status, rechecks: (i.rechecks || []).length })),
    liveChecks: rounds.flatMap((r) => r.checks.filter((c) => String(c.person) === String(profileId)).map((c) => ({ day: r.day, time: R.clockText(r.savedMinute ?? 0), byName: r.byName, question: c.question, answer: c.answer, match: c.match }))),
  };
};

const journey = async () => ({});
const approvals = async () => [];

// HR Team Work (Admin panel): each HR person today - checklist, end-of-day report, floor rounds, surprise checks,
// spot checks waiting and calls logged. Read only.
const teamWork = async ({ today: day = todayOf(), settings } = {}) => {
  const s = settings || await loadSettings();
  const config = await S.loadConfig();
  const nowMin = R.minutesNow();
  const working = R.isWorkingDay(day, s);
  const logins = await S.hrLogins();
  const HrActivity = require('../../models/HrActivity');
  const nextDay = new Date(Date.parse(`${day}T00:00:00+05:30`) + 86400000);
  const [eods, rounds, pings, pending, activity, ticks] = await Promise.all([
    HrOpsEod.find({ day }).select('user done blockers tomorrow at').lean(),
    HrRound.find({ day, status: 'saved' }).select('by').lean(),
    HrPing.find({ day, answeredMinute: { $ne: null } }).select('by').lean(),
    HrOpsTick.aggregate([{ $match: { verdict: 'pending', undone: false } }, { $group: { _id: '$user', n: { $sum: 1 } } }]),
    HrActivity.aggregate([{ $match: { at: { $gte: new Date(`${day}T00:00:00+05:30`), $lt: nextDay } } }, { $group: { _id: '$by', n: { $sum: 1 }, last: { $max: '$at' } } }]),
    // Everything ticked that day (daily, weekly and monthly tasks), with its note.
    HrOpsTick.find({ day, undone: false }).select('user taskText at proof proofType verdict period').sort({ at: 1 }).lean(),
  ]);
  const countBy = (list, key = 'by') => list.reduce((map, x) => map.set(String(x[key]), (map.get(String(x[key])) || 0) + 1), new Map());
  const roundsBy = countBy(rounds); const pingsBy = countBy(pings);
  const pendingBy = new Map(pending.map((p) => [String(p._id), p.n]));
  const activityBy = new Map(activity.map((a) => [String(a._id), a]));
  const eodBy = new Map(eods.map((e) => [String(e.user), e]));
  const ticksBy = ticks.reduce((map, x) => map.set(String(x.user), [...(map.get(String(x.user)) || []), x]), new Map());
  const people = [];
  for (const member of logins) {
    const tasks = working ? (await S.tasksFor(member.level)).filter((x) => x.freq === 'd') : [];
    // A past day is read as a whole day (now = the real today).
    const evidence = working ? await S.evidenceFor({ userId: member.id, from: day, to: day, settings: s, config, now: todayOf(), nowMin }) : null;
    const done = evidence ? tasks.filter((x) => evidence.isDone(x, day)).length : 0;
    people.push({
      id: member.id, name: member.name, role: member.role, level: member.level,
      checklistDone: done, checklistTotal: tasks.length, checklistPercent: pct(done, tasks.length),
      eodSubmitted: eodBy.has(member.id),
      eod: eodBy.has(member.id) ? { done: eodBy.get(member.id).done || '', blockers: eodBy.get(member.id).blockers || '', tomorrow: eodBy.get(member.id).tomorrow || '', at: eodBy.get(member.id).at || null } : null,
      ticks: (ticksBy.get(member.id) || []).map((x) => ({ task: x.taskText, at: x.at, note: x.proofType === 'system' ? '' : x.proof || '', bySystem: x.verdict === 'system', period: x.period })), roundsDone: roundsBy.get(member.id) || 0, checksAnswered: pingsBy.get(member.id) || 0,
      callsToday: evidence?.calls?.[day] || 0, callTarget: config.callTarget,
      proofsWaiting: pendingBy.get(member.id) || 0,
      actionsToday: activityBy.get(member.id)?.n || 0, lastActionAt: activityBy.get(member.id)?.last || null,
    });
  }
  const team = await teamToday({ today: day, settings: s });
  return { day, working, people, roundsPercent: team.roundsPercent, checksPercent: team.checksPercent, rounds: team.rounds ? { done: team.rounds.done, missed: team.rounds.missed, total: team.rounds.total, target: team.rounds.target } : null };
};

module.exports = { teamWork, journey, approvals, inbox, forEmployee, today, discipline };
