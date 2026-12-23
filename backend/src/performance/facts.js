// What the CRM holds of one person's work in one month, read for the scorecard. Two kinds of facts:
//   lines   the lines of the daily report (src/daily/metrics.js) run over the whole month: the same records the daily
//           report shows, so a scorecard never disagrees with the reports
//   counts  a few counts the lines do not hold, mostly "how much was due": given tasks, the daily reports themselves,
//           flags, care sessions due, attendance, and some of a role's own (digital POs, medicine orders, the team's reports)
// A part that cannot be read is null and named in `unavailable`: it is then shown as "not available", never as 0.
//
// Every record is read once for the month and carries the day it belongs to, so the same records give the month's
// numbers and each single day's numbers (`dayFacts(day)`): the days of a month always add up to the month.
const { ROLES } = require('../constants/roles');
const CareSession = require('../models/CareSession');
const DigitalPurchaseOrder = require('../models/DigitalPurchaseOrder');
const MedicineJob = require('../models/MedicineJob');
const ReceptionistChecklistRecord = require('../models/ReceptionistChecklistRecord');
const HrEmployee = require('../hr/models/HrEmployee');
const HrAttendance = require('../hr/modules/attendance/models/HrAttendance');
const { DailyReport, DailyTask, DailyLeave, DailyFlag } = require('../daily/models');
const { METRICS, REPORTING_ROLES } = require('../daily/metrics');
const { COUNTS: RED_COUNTS } = require('../daily/flags');
const { atIst, dayOf, DAY_MS, weekdayOf } = require('../daily/time');
const { eodState, routineDone } = require('../daily/rules');
const S = require('../daily/service');
const { daysOfMonth, openDays } = require('./rules');
const { START_DAY } = require('./start');

// Lines that read one day only, so they cannot be run over a month (the Reception checklist is counted below).
const DAY_ONLY = new Set(['rec.checklist']);
// A record as the measures need it, with the day it happened on.
const slim = (r) => ({ at: r.at || null, tag: r.tag || '', what: r.what || '', due: r.due || null, came: r.came || null, day: r.at ? dayOf(r.at) : '' });
const count = (list, test) => list.filter(test).length;

// The month as a period: its days, the moments it runs between, and how much of it has passed. With `startDay` the
// month begins on that day when it falls inside it (the month the counting starts in): `openDays` are then the open
// days from that day on, and `fullOpenDays` the open days of the whole month (what a monthly target is set for).
const periodOf = (month, now, weeklyOff = [], startDay = '') => {
  const days = daysOfMonth(month).filter((day) => !startDay || day >= startDay); const firstDay = days[0]; const monthEnd = days[days.length - 1];
  const today = dayOf(now);
  const running = monthEnd >= today;
  const lastDay = running ? today : monthEnd;
  const from = atIst(firstDay);
  const to = running ? new Date(now) : new Date(atIst(monthEnd).getTime() + DAY_MS);
  const isOpen = (day) => !weeklyOff.includes(weekdayOf(day));
  const total = days.filter(isOpen).length; const passed = days.filter((day) => isOpen(day) && day <= lastDay).length;
  return { month, days, firstDay, monthEnd, lastDay, today, running, from, to, weeklyOff, openDays: total, openDaysPassed: passed, fullOpenDays: openDays(month, weeklyOff), share: total > 0 ? Math.min(1, passed / total) : 1 };
};

const readLines = async (user, p, unavailable) => {
  const lines = {};
  const ctx = { user: { _id: user._id, name: user.name }, day: p.lastDay, from: p.from, to: p.to };
  for (const metric of METRICS[user.role] || []) {
    if (metric.group === 'due' || DAY_ONLY.has(metric.key)) continue;
    try {
      // One line after another: the link to the database is slow.
      // eslint-disable-next-line no-await-in-loop
      const records = await metric.run(ctx);
      if (records) lines[metric.key] = records.map(slim); // null: the line does not apply to this person
    } catch (error) {
      console.error(`Performance line ${metric.key} of ${user.name}: ${error.message}`);
      unavailable.push(metric.label);
    }
  }
  return lines;
};

// ---- The counts. Each reader gives { items, make }: the records of the month, each with its `day`, and how a list of
// ---- them (the whole month, or one day) becomes the numbers the measures read. ----

// Given tasks that were due in the period (a task belongs to the day of its deadline).
const tasksOf = async (user, p) => {
  // Given tasks and the ones the person added themself are kept the same way, so both are counted here.
  const rows = await DailyTask.find({ assignee: user._id, dueAt: { $gte: p.from, $lt: p.to }, status: { $ne: 'cancelled' } }).select('status dueAt doneAt late returns.at').lean();
  const items = rows.map((t) => ({ day: dayOf(t.dueAt), done: Boolean(t.doneAt), onTime: Boolean(t.doneAt) && !t.late, verified: t.status === 'verified', returned: (t.returns || []).length > 0 }));
  const make = (list) => {
    const checked = list.filter((t) => t.verified || t.returned);
    return { due: list.length, done: count(list, (t) => t.done), onTime: count(list, (t) => t.onTime), checked: checked.length, firstPass: count(checked, (t) => t.verified && !t.returned) };
  };
  return { items, make };
};

// For each person: every day of the period with whether an end-of-day report was expected that day and the report that
// was sent. reports: the end-of-day reports of the period; leaves: [{ user, day }]. A day whose report time has not
// come is not expected yet. `isOff(day, person)`: the person's day off (the clinic's closed day, or their own weekly off).
const reportEntries = ({ people, reports, leaves, p, settings, start, now, isOff = (day) => S.isOff(day, settings) }) => {
  const eod = new Map(reports.map((r) => [`${r.user}|${r.day}`, r]));
  const away = new Set(leaves.map((l) => `${l.user}|${l.day}`));
  const out = new Map();
  for (const person of people) {
    const id = String(person._id); const list = [];
    for (const day of p.days.filter((d) => d <= p.lastDay)) {
      const report = eod.get(`${id}|${day}`) || null;
      const skipped = isOff(day, person) || away.has(`${id}|${day}`) || S.isBefore(day, person, start);
      const expected = !skipped && !(!report && eodState({ report: null, day, settings, now, off: false }) === 'due');
      if (expected || report) list.push({ day, expected, report });
    }
    out.set(id, list);
  }
  return out;
};
const reportTally = (list) => {
  const expected = list.filter((e) => e.expected);
  return { expected: expected.length, sent: count(expected, (e) => e.report), onTime: count(expected, (e) => e.report && !e.report.late) };
};
// The same, already added up for each person: { expected, sent, onTime }.
const reportDays = (input) => new Map([...reportEntries(input)].map(([id, list]) => [id, reportTally(list)]));
const wasChecked = (r) => Boolean(r.reviewState) || (r.returns || []).length > 0;

// The person's own daily reports of the month, and the checklist as the kept reports hold it.
const reportsOf = async (user, p, now) => {
  const [settings, start, rows, leaves] = await Promise.all([
    S.loadSettings(), S.startDay(),
    DailyReport.find({ user: user._id, day: { $gte: p.firstDay, $lte: p.lastDay }, slot: { $in: ['eod', 'close'] } }).select('user day slot late reviewState returns.at routine.kind routine.done routine.count').lean(),
    DailyLeave.find({ user: user._id, day: { $gte: p.firstDay, $lte: p.lastDay } }).select('user day').lean(),
  ]);
  const eods = rows.filter((r) => r.slot === 'eod');
  const reports = {
    items: reportEntries({ people: [user], reports: eods, leaves, p, settings, start, now, isOff: (await S.offRule(settings)).isOff }).get(String(user._id)),
    make: (list) => {
      const checked = list.filter((e) => e.report && wasChecked(e.report));
      return { ...reportTally(list), checked: checked.length, firstPass: count(checked, (e) => !(e.report.returns || []).length) };
    },
  };
  // The checklist of a day: as the day ended (the whole-day copy), else as the report was sent.
  const perDay = new Map();
  for (const r of rows) if (r.slot === 'close' || !perDay.has(r.day)) perDay.set(r.day, r.routine || []);
  const routine = {
    items: [...perDay].map(([day, list]) => ({ day, total: list.length, done: list.filter(routineDone).length })),
    make: (list) => list.reduce((sum, d) => ({ total: sum.total + d.total, done: sum.done + d.done }), { total: 0, done: 0 }),
  };
  return { reports, routine };
};

const flagsOf = async (user, p) => {
  const rows = await DailyFlag.find({ person: user._id, day: { $gte: p.firstDay, $lte: p.lastDay } }).select('kind state day').lean();
  return {
    items: rows.map((f) => ({ day: f.day, green: f.kind === 'green' && f.state === 'given', red: f.kind === 'red' && RED_COUNTS.includes(f.state) })),
    make: (list) => ({ green: count(list, (f) => f.green), red: count(list, (f) => f.red) }),
  };
};

// Days of the HR attendance register. Null when HR has no record of this login.
const attendanceOf = async (user, p) => {
  const profile = await HrEmployee.findOne({ user: user._id }).select('_id').lean();
  if (!profile) return null;
  const rows = await HrAttendance.find({ employee: profile._id, date: { $gte: p.firstDay, $lte: p.lastDay } }).select('code date').lean();
  return {
    items: rows.map((r) => ({ day: r.date, code: r.code })),
    make: (list) => {
      const of = (...codes) => count(list, (r) => codes.includes(r.code));
      return { present: of('P', 'L', 'H'), short: of('L'), half: of('H'), absent: of('A'), leave: of('V', 'U') };
    },
  };
};

// Care sessions of the PCC's patients that were due in the period (a session belongs to its due day). A session of
// today that is still open is not "due and not done" yet: it is counted from tomorrow.
const KINDS = ['FCF', 'FU', 'FS', 'DT'];
const sessionsOf = async (user, p) => {
  const rows = await CareSession.find({ assignee: user._id, targetDate: { $gte: p.firstDay, $lte: p.lastDay }, status: { $ne: 'cancelled' } }).select('code status targetDate completedAt').lean();
  const items = rows.filter((s) => s.targetDate < p.today || ['completed', 'missed'].includes(s.status)).map((s) => ({
    day: s.targetDate, kind: String(s.code || '').split('-')[0], done: s.status === 'completed', missed: s.status === 'missed',
    onDay: s.status === 'completed' && Boolean(s.completedAt) && dayOf(s.completedAt) <= s.targetDate,
  }));
  const tally = (list) => ({ due: list.length, done: count(list, (s) => s.done), onDay: count(list, (s) => s.onDay), missed: count(list, (s) => s.missed) });
  return { items, make: (list) => ({ all: tally(list), ...Object.fromEntries(KINDS.map((kind) => [kind, tally(list.filter((s) => s.kind === kind))])) }) };
};

const digitalOf = async (user, p) => {
  const rows = await DigitalPurchaseOrder.find({ createdBy: user._id, createdAt: { $gte: p.from, $lt: p.to }, status: { $ne: 'deleted' } }).select('signed.at createdAt').lean();
  return {
    items: rows.map((d) => ({ day: dayOf(d.createdAt), signed: Boolean(d.signed?.at) })),
    make: (list) => ({ sent: list.length, signed: count(list, (d) => d.signed) }),
  };
};

// Medicine orders: released on or before the "ready by" date (on the day of the release), and passed at the final
// check without a hold (on the day of the final check).
const MADE_BY = ['prepare', 'pack2']; // whose work the final check looks at (as the overview's mistakes list names it)
const jobsOf = async (user, p) => {
  const within = { $gte: p.from, $lt: p.to };
  const inside = (at) => Boolean(at) && new Date(at) >= p.from && new Date(at) < p.to;
  const stageAt = (job, key) => (job.stages || []).find((s) => s.key === key && inside(s.doneAt))?.doneAt || null;
  const [released, checked] = await Promise.all([
    MedicineJob.find({ stages: { $elemMatch: { key: 'release', doneAt: within, doneByName: user.name } } }).select('readyByDate stages.key stages.doneAt stages.doneByName').lean(),
    MedicineJob.find({ $and: [{ stages: { $elemMatch: { key: 'final', doneAt: within } } }, { stages: { $elemMatch: { key: { $in: MADE_BY }, doneByName: user.name } } }] }).select('events.action stages.key stages.doneAt').lean(),
  ]);
  // A "ready by" date from before the start is not judged: that order was already pending when the counting began.
  const items = [
    ...released.map((j) => { const at = stageAt(j, 'release'); const dated = Boolean(j.readyByDate && at) && dayOf(j.readyByDate) >= START_DAY; return { type: 'released', day: at ? dayOf(at) : '', dated, onTime: dated && dayOf(at) <= dayOf(j.readyByDate) }; }),
    ...checked.map((j) => { const at = stageAt(j, 'final'); return { type: 'checked', day: at ? dayOf(at) : '', firstPass: !(j.events || []).some((e) => e.action === 'Final verification hold') }; }),
  ];
  const make = (list) => {
    const out = list.filter((x) => x.type === 'released'); const seen = list.filter((x) => x.type === 'checked');
    return { released: out.length, withDate: count(out, (x) => x.dated), onTime: count(out, (x) => x.onTime), checked: seen.length, firstPass: count(seen, (x) => x.firstPass) };
  };
  return { items, make };
};

const checklistOf = async (user, p) => {
  const rows = await ReceptionistChecklistRecord.find({ receptionist: user._id, date: { $gte: p.firstDay, $lte: p.lastDay }, completed: true }).select('reviewVerdict date').lean();
  return {
    items: rows.map((r) => ({ day: r.date, notOk: r.reviewVerdict === 'not_ok' })),
    make: (list) => ({ done: list.length, notOk: count(list, (r) => r.notOk) }),
  };
};

// The Manager's own work: whether the team's reports come in and get checked, the tasks they gave, and the Red Flags.
const managerOf = async (user, p, now) => {
  const days = { $gte: p.firstDay, $lte: p.lastDay };
  const [settings, start, people, reports, leaves, tasks, red, green] = await Promise.all([
    S.loadSettings(), S.startDay(), S.reporters(),
    DailyReport.find({ day: days, slot: 'eod' }).select('user day late reviewState returns.at').lean(),
    DailyLeave.find({ day: days }).select('user day').lean(),
    DailyTask.find({ givenBy: user._id, doneAt: { $gte: p.from, $lt: p.to }, status: { $ne: 'cancelled' } }).select('status doneAt returns.at').lean(),
    DailyFlag.find({ kind: 'red', day: days, state: { $ne: 'removed' } }).select('state day').lean(),
    DailyFlag.find({ kind: 'green', state: 'given', raisedBy: user._id, day: days }).select('day').lean(),
  ]);
  const team = [...reportEntries({ people, reports, leaves, p, settings, start, now, isOff: (await S.offRule(settings)).isOff }).values()].flat().filter((e) => e.expected);
  const items = [
    ...team.map((e) => ({ type: 'team', day: e.day, sent: Boolean(e.report) })),
    ...reports.map((r) => ({ type: 'report', day: r.day, checked: wasChecked(r) })),
    ...tasks.map((t) => ({ type: 'task', day: dayOf(t.doneAt), checked: t.status === 'verified' || (t.returns || []).length > 0 })),
    ...red.map((f) => ({ type: 'red', day: f.day, decided: f.state !== 'checking' })),
    ...green.map((f) => ({ type: 'green', day: f.day })),
  ];
  const make = (list) => {
    const of = (type) => list.filter((x) => x.type === type);
    return {
      teamExpected: of('team').length, teamSent: count(of('team'), (x) => x.sent),
      reportsSent: of('report').length, reportsChecked: count(of('report'), (x) => x.checked),
      tasksDone: of('task').length, tasksChecked: count(of('task'), (x) => x.checked),
      flagsRaised: of('red').length, flagsDecided: count(of('red'), (x) => x.decided), greenGiven: of('green').length,
    };
  };
  return { items, make };
};

// The facts of the whole month (no day), or of one day of it, from what was read once. `weeklyOff`: the closed days
// of the week, for the measures that count working days.
const factsFrom = (lines, parts, day = '', weeklyOff = []) => {
  const of = (list) => (day ? list.filter((x) => x.day === day) : list);
  const facts = { weeklyOff, lines: Object.fromEntries(Object.entries(lines).map(([key, list]) => [key, of(list)])) };
  for (const [name, part] of Object.entries(parts)) facts[name] = part ? part.make(of(part.items)) : null;
  return facts;
};

// Everything of one person and one month: `facts` of the month, and `dayFacts(day)` for any day of it.
const readFacts = async (user, month, now = new Date()) => {
  const settings = await S.loadSettings();
  // The person's own days off (their own weekly off where HR has set one, else the clinic's closed days).
  const p = periodOf(month, now, (await S.offRule(settings)).daysOf(user), START_DAY);
  const unavailable = [];
  const safe = async (name, run) => { try { return await run(); } catch (error) { console.error(`Performance ${name} of ${user.name}: ${error.message}`); unavailable.push(name); return null; } };
  const lines = await readLines(user, p, unavailable);
  const role = user.role; const reporter = REPORTING_ROLES.includes(role);
  const parts = {};
  parts.tasks = await safe('Given tasks', () => tasksOf(user, p));
  parts.flags = await safe('Flags', () => flagsOf(user, p));
  parts.attendance = await safe('Attendance', () => attendanceOf(user, p));
  if (reporter) { const own = await safe('Daily reports', () => reportsOf(user, p, now)); parts.reports = own?.reports || null; parts.routine = own?.routine || null; }
  if (role === ROLES.ASSISTANT_DOCTOR) parts.sessions = await safe('Care sessions due', () => sessionsOf(user, p));
  if (role === ROLES.POST_COUNSELOR) parts.digital = await safe('Digital POs', () => digitalOf(user, p));
  if (role === ROLES.MEDICINE_DEPARTMENT) parts.jobs = await safe('Medicine orders', () => jobsOf(user, p));
  if (role === ROLES.RECEPTIONIST) parts.checklist = await safe('Reception checklist', () => checklistOf(user, p));
  if (role === ROLES.MANAGER) parts.manager = await safe('Team reports and checks', () => managerOf(user, p, now));
  return { facts: factsFrom(lines, parts, '', p.weeklyOff), dayFacts: (day) => factsFrom(lines, parts, day, p.weeklyOff), period: p, unavailable };
};
const isOpenDay = (day, weeklyOff = []) => !weeklyOff.includes(weekdayOf(day));

module.exports = { readFacts, factsFrom, periodOf, reportDays, reportEntries, slim, isOpenDay };
