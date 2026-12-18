// The day of one HR person as the system itself can count it: the system checks of My Day (what each one reads and
// where it stands now), the assigned tasks with their progress, and the day report sent with the end-of-day report
// (checklist, attendance register, floor rounds, calls, assigned tasks and the actions in the Activity Log).
const HrActivity = require('../../models/HrActivity');
const { today: todayOf, addDays } = require('../../utils/dates');
const { HrOpsTick, HrOpsTodo } = require('./models/tasks');
const S = require('./service');
const R = require('./rules');

const pct = (done, total) => (total ? Math.round((done / total) * 100) : 0);
const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

// The attendance register of a day in numbers (null when the attendance module cannot be read).
const attendanceOf = async (day, settings) => {
  try { return await require('../attendance/summary').dayRegister({ day, settings }); } catch { return null; }
};
const attendanceDone = (a) => (a ? a.expected === 0 || a.marked / a.expected >= 0.9 : null);

// ---- the system checks: what each one reads in the CRM, and the page where that work is done ----
const CHECKS = {
  att: { name: 'Attendance register', page: 'attendance', reads: "Reads today's register in Attendance & Leave. It is done when at least 90% of the people expected today have a status (marked by HR, or by their own Start day)." },
  rounds: { name: 'Floor rounds', page: 'rounds', reads: 'Reads the rounds saved in Floor Rounds. It is done when the round slots of the day are over and at least 90% of them were done.' },
  calls: { name: 'Hiring calls', page: 'candidates', reads: 'Reads the calls you log on candidates (Candidates, call log). It is done when the calls of today reach the daily target.' },
  eod: { name: 'End-of-day report', page: 'report', reads: 'Reads your end-of-day report on this page. It is done when the report of today is submitted.' },
  fu: { name: 'Candidate follow-ups', page: 'candidates', reads: 'Reads the next follow-up date of every open candidate. It is done when no follow-up is overdue.' },
  leave: { name: 'Leave requests', page: 'attendance', reads: 'Reads the leave requests in Attendance & Leave. It is done when no request is waiting for a decision.' },
};
// Where one check stands right now, in words and numbers.
const checkNow = (key, { day, settings, config, nowMin, evidence, attendance, eodDone }) => {
  if (key === 'att') return attendance ? { value: attendance.marked, target: attendance.expected, now: attendance.expected ? `${attendance.marked} of ${attendance.expected} people marked (${pct(attendance.marked, attendance.expected)}%)` : 'Nobody is expected today' } : { now: '' };
  if (key === 'rounds') {
    const r = S.roundsOfDay(day, settings, evidence?.rounds?.[day], day === todayOf() ? nowMin : null);
    return { value: r.done, target: r.target, now: r.total ? `${r.done} of ${r.total} rounds done, ${r.missed} missed (needs ${r.target})${r.closed ? '' : '. Decided when the last slot is over'}` : 'No round slots today' };
  }
  if (key === 'calls') { const n = evidence?.calls?.[day] || 0; return { value: n, target: config.callTarget, now: `${n} of ${config.callTarget} calls logged today` }; }
  if (key === 'eod') return { now: eodDone ? 'Report submitted' : 'Not submitted yet' };
  return { now: '' };
};
// The checks behind a person's daily tasks: [{ key, name, reads, page, connected, done, now, value, target, tasks, at }].
const checksOf = (dailyTasks, base) => {
  const keys = [...new Set(dailyTasks.filter((t) => t.auto).map((t) => t.auto))];
  return keys.map((key) => {
    const mine = dailyTasks.filter((t) => t.auto === key);
    const info = CHECKS[key] || { name: key, page: '', reads: '' };
    return {
      key, ...info, connected: mine.every((t) => t.connected), done: mine.every((t) => t.done),
      ...checkNow(key, { ...base, eodDone: key === 'eod' && mine.every((t) => t.done) }),
      tasks: mine.map((t) => ({ id: t.id, text: t.text, group: t.group })), at: mine.find((t) => t.tick?.at)?.tick.at || null,
    };
  });
};

// ---- assigned tasks ----
const todoView = (t, day = todayOf()) => {
  const done = t.status === 'done';
  const progress = done ? 100 : Math.max(0, Math.min(99, Math.round(Number(t.progress) || 0)));
  const updates = t.updates || [];
  const last = updates[updates.length - 1] || null;
  return {
    id: String(t._id), text: t.text, assignee: String(t.assignee), assigneeName: t.assigneeName, due: t.due, priority: t.priority, status: t.status,
    progress, state: done ? 'done' : progress > 0 ? 'in_progress' : 'not_started', overdue: t.status === 'open' && Boolean(t.due) && t.due < day,
    createdByName: t.createdByName, createdAt: t.createdAt || null, own: String(t.createdBy || '') === String(t.assignee),
    startedAt: t.startedAt || null, doneAt: t.doneAt || null, note: last?.note || '', updatedAt: last?.at || t.doneAt || null,
    updates: updates.slice(-8).reverse().map((u) => ({ at: u.at, byName: u.byName, progress: u.progress, note: u.note })),
  };
};
// Open tasks first (overdue, then by due date), then the ones finished in the last 30 days, newest first.
const listTodos = async (filter = {}, day = todayOf()) => {
  const since = new Date(Date.parse(`${addDays(day, -30)}T00:00:00+05:30`));
  const rows = await HrOpsTodo.find({ ...filter, $or: [{ status: 'open' }, { status: 'done', $or: [{ doneAt: { $gte: since } }, { doneAt: null }] }] }).sort({ createdAt: -1 }).limit(120).lean();
  const rank = (t) => (t.status === 'open' ? 0 : 1);
  return rows.map((t) => todoView(t, day)).sort((a, b) => rank(a) - rank(b)
    || (a.status === 'open' ? (Number(b.overdue) - Number(a.overdue)) || (a.due || '9999').localeCompare(b.due || '9999') : new Date(b.doneAt || 0) - new Date(a.doneAt || 0)));
};

// ---- the day report (kept with the end-of-day report) ----
// `data` = the person's day as My Day shows it ({ tasks, counts }), `ctx` = { day, settings, config, nowMin, evidence, attendance }.
const buildDayReport = async ({ member, data, ctx }) => {
  const { day } = ctx;
  const from = new Date(`${day}T00:00:00+05:30`);
  const to = new Date(from.getTime() + 86400000);
  const [ticks, todos, actions, attendance] = await Promise.all([
    HrOpsTick.find({ user: member.id, day, undone: false }).select('taskText at proof proofType verdict').sort({ at: 1 }).lean(),
    HrOpsTodo.find({ assignee: member.id, status: { $ne: 'cancelled' }, $or: [{ status: 'open' }, { doneAt: { $gte: from, $lt: to } }] }).sort({ createdAt: 1 }).limit(60).lean(),
    HrActivity.aggregate([
      { $match: { by: require('mongoose').Types.ObjectId.createFromHexString(String(member.id)), at: { $gte: from, $lt: to }, action: { $nin: ['Task ticked', 'Task unticked'] } } },
      { $group: { _id: { area: '$area', action: '$action' }, n: { $sum: 1 }, first: { $min: '$at' }, last: { $max: '$at' } } },
      { $sort: { n: -1 } }, { $limit: 40 },
    ]),
    ctx.attendance !== undefined ? ctx.attendance : attendanceOf(day, ctx.settings),
  ]);
  const daily = data.tasks.d;
  const byHand = daily.filter((t) => !t.auto);
  const bySystem = daily.filter((t) => t.auto);
  const count = (list) => ({ done: list.filter((t) => t.done).length, total: list.length, percent: pct(list.filter((t) => t.done).length, list.length) });
  const groups = [...new Set(daily.map((t) => t.group))].map((group) => ({ group, ...count(daily.filter((t) => t.group === group)) }));
  const rounds = S.roundsOfDay(day, ctx.settings, ctx.evidence?.rounds?.[day], day === todayOf() ? ctx.nowMin : null);
  const calls = ctx.evidence?.calls?.[day] || 0;
  const assigned = todos.map((t) => todoView(t, day));
  const movedToday = (t) => t.updatedAt && new Date(t.updatedAt) >= from && new Date(t.updatedAt) < to;
  const allActions = actions.reduce((sum, a) => sum + a.n, 0);
  return {
    day, builtAt: new Date(), name: member.name,
    checklist: {
      ...count(daily), byHand: count(byHand), bySystem: count(bySystem), groups,
      week: { ...data.counts.w, percent: pct(data.counts.w.done, data.counts.w.total) }, month: { ...data.counts.m, percent: pct(data.counts.m.done, data.counts.m.total) },
      notDone: daily.filter((t) => !t.done).map((t) => ({ text: t.text, group: t.group, system: Boolean(t.auto) })).slice(0, 60),
    },
    ticks: ticks.map((t) => ({ text: t.taskText, at: t.at, note: t.proofType === 'system' ? '' : t.proof || '', bySystem: t.verdict === 'system' })),
    checks: checksOf(daily, { ...ctx, attendance }).map((c) => ({ key: c.key, name: c.name, done: c.done, connected: c.connected, now: c.now })),
    attendance: attendance ? { ...attendance, percent: pct(attendance.marked, attendance.expected) } : null,
    rounds: { done: rounds.done, total: rounds.total, missed: rounds.missed, target: rounds.target, percent: pct(rounds.done, rounds.total) },
    calls: { done: calls, target: ctx.config.callTarget, percent: Math.min(100, pct(calls, ctx.config.callTarget)) },
    assigned: {
      open: assigned.filter((t) => t.status === 'open').length, notStarted: assigned.filter((t) => t.state === 'not_started').length,
      inProgress: assigned.filter((t) => t.state === 'in_progress').length, doneToday: assigned.filter((t) => t.state === 'done').length,
      overdue: assigned.filter((t) => t.overdue).length,
      items: assigned.map((t) => ({ text: t.text, progress: t.progress, state: t.state, due: t.due, overdue: t.overdue, note: t.note, updatedAt: t.updatedAt, movedToday: Boolean(movedToday(t)), givenBy: t.createdByName })),
    },
    activity: {
      total: allActions,
      first: actions.length ? new Date(Math.min(...actions.map((a) => +new Date(a.first)))) : null,
      last: actions.length ? new Date(Math.max(...actions.map((a) => +new Date(a.last)))) : null,
      groups: actions.map((a) => ({ area: a._id.area || '', action: a._id.action || '', n: a.n })),
    },
  };
};

module.exports = { CHECKS, attendanceOf, attendanceDone, checksOf, todoView, listTodos, buildDayReport, pct, plural };
