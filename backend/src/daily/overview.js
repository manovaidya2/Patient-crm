// The overview for the seniors (Admin, Doctor): how the clinic ran in a period, what is late right now, who did what,
// whose work had mistakes, and whether the Manager checks the reports. Everything is read from records; nothing is an
// opinion: a mistake is listed only where somebody sent the work back or marked it wrong, with their reason.
const { countSalesBookings } = require('../sales/forOperation');
const AppointmentManagementEntry = require('../models/AppointmentManagementEntry');
const SalesSheetAudit = require('../models/SalesSheetAudit');
const PurchaseOrder = require('../models/PurchaseOrder');
const Patient = require('../models/Patient');
const MedicineJob = require('../models/MedicineJob');
const CareSession = require('../models/CareSession');
const { ROLE_LABELS } = require('../constants/roles');
const { cached } = require('../utils/readCache');
const { DailyReport, DailyTask, DailyLeave, DailyFlag } = require('./models');
const { STAGE_LABEL, CALL_KEYS, patientLabel, kindOf } = require('./metrics');
const { atIst, dayOf, addDays, DAY_MS } = require('./time');
const { eodState, summaryOf, flagOf } = require('./rules');
const F = require('./flags');
const S = require('./service');
const Q = require('./queries');

const round = (n) => Math.round(n);
const median = (list) => { if (!list.length) return null; const s = [...list].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// A part that cannot be read is null ("not available"), so one slow or broken source never hides the rest.
const safe = (name, promise) => Promise.resolve(promise).catch((error) => { console.error(`Daily overview ${name}: ${error.message}`); return null; });

// ---- 1. The business, step by step ----
const nested = async (path, dateField, from, to, { match = {}, sum = null } = {}) => {
  const parts = path.split('.'); const full = `${path}.${dateField}`;
  const [row] = await Patient.aggregate([
    { $match: { [full]: { $gte: from, $lt: to } } },
    { $project: { [path]: 1 } },
    ...parts.map((_, i) => ({ $unwind: `$${parts.slice(0, i + 1).join('.')}` })),
    { $match: { [full]: { $gte: from, $lt: to }, ...Object.fromEntries(Object.entries(match).map(([k, v]) => [`${path}.${k}`, v])) } },
    { $group: { _id: null, count: { $sum: 1 }, sum: { $sum: sum ? `$${path}.${sum}` : 0 } } },
  ]);
  return { count: row?.count || 0, sum: row?.sum || 0 };
};
const FLOW = [
  ['booked', 'Appointments booked', (r) => countSalesBookings(r)],
  ['arrived', 'Patients arrived', async (r) => (await SalesSheetAudit.distinct('rowId', { action: { $in: ['Arrival marked', 'Online consultation marked'] }, createdAt: r })).length],
  ['opd', 'OPD completed', (r) => AppointmentManagementEntry.countDocuments({ 'visitFlow.opdCompletedAt': r })],
  ['counselled', 'Post-counselling done', (r) => AppointmentManagementEntry.countDocuments({ 'visitFlow.postCounsellingCompletedAt': r })],
  ['bought', 'Bought the treatment', (r) => AppointmentManagementEntry.countDocuments({ 'postCounseling.outcome.kind': 'converted', 'postCounseling.outcome.at': r })],
  ['notBought', 'Did not buy', (r) => AppointmentManagementEntry.countDocuments({ 'postCounseling.outcome.kind': 'not_purchased', 'postCounseling.outcome.at': r }), { lessIsBetter: true }],
  ['payments', 'Payments added', (r) => nested('stages.payments', 'createdAt', r.$gte, r.$lt, { match: { approvalStatus: { $ne: 'cancelled' } }, sum: 'amount' }), { money: true }],
  ['released', 'Medicines made and released', (r) => MedicineJob.countDocuments({ stages: { $elemMatch: { key: 'release', doneAt: r } } })],
  ['dispatched', 'Medicines dispatched', async (r) => (await nested('stages.medicineRequests', 'courier.dispatchedAt', r.$gte, r.$lt)).count],
  ['delivered', 'Medicines delivered', async (r) => (await nested('stages.medicineRequests', 'courier.deliveredAt', r.$gte, r.$lt)).count],
  ['sessions', 'Follow-ups and family sessions done', (r) => CareSession.countDocuments({ completedAt: r })],
  ['missed', 'Sessions missed', (r) => CareSession.countDocuments({ missedAt: r }), { lessIsBetter: true }],
];
const business = async (range, before) => Promise.all(FLOW.map(async ([key, label, run, options = {}]) => {
  const [now, then] = await Promise.all([safe(key, run(range)), safe(key, run(before))]);
  const count = (v) => (v === null ? null : typeof v === 'object' ? v.count : v);
  return { key, label, count: count(now), before: count(then), ...(options.money && now ? { amount: now.sum, amountBefore: then?.sum ?? null } : {}), lessIsBetter: Boolean(options.lessIsBetter) };
}));

// ---- 2. Late right now ----
const LATE_LIMIT = 8;
const lateList = async (key, label, Model, filter, sort, select, map) => {
  const [count, rows] = await Promise.all([Model.countDocuments(filter), Model.find(filter).sort(sort).limit(LATE_LIMIT).select(select).lean()]);
  return { key, label, count, items: rows.map(map) };
};
const lateNow = async (now) => {
  const today = dayOf(now); const dayAgo = new Date(now.getTime() - DAY_MS);
  const jobStep = (j) => { const next = (j.stages || []).find((s) => !s.doneAt); return next ? STAGE_LABEL[next.key] || next.key : ''; };
  return (await Promise.all([
    safe('late po', lateList('po', 'Purchase orders not verified for over a day', PurchaseOrder, { status: 'pending', createdAt: { $lt: dayAgo } }, { createdAt: 1 }, 'patientName patientCode poNumber createdAt', (p) => ({ title: patientLabel(p), detail: p.poNumber, who: 'In Transit', since: p.createdAt, href: `/admin/purchase-orders/${p._id}` }))),
    safe('late jobs', lateList('job', 'Medicines past their ready date', MedicineJob, { status: 'open', readyByDate: { $lt: atIst(today), $ne: null } }, { readyByDate: 1 }, 'patientName patientCode poNumber readyByDate stages.key stages.doneAt', (j) => ({ title: patientLabel(j), detail: [j.poNumber, jobStep(j) && `waiting at: ${jobStep(j)}`].filter(Boolean).join(' · '), who: 'Medicine Department', since: j.readyByDate, href: `/admin/medicine-jobs/${j._id}` }))),
    safe('hold', lateList('hold', 'Medicines on hold', MedicineJob, { status: 'open', 'hold.active': true }, { 'hold.at': 1 }, 'patientName patientCode poNumber hold', (j) => ({ title: patientLabel(j), detail: [j.poNumber, j.hold?.reason].filter(Boolean).join(' · '), who: j.hold?.byName ? `held by ${j.hold.byName}` : '', since: j.hold?.at, href: `/admin/medicine-jobs/${j._id}` }))),
    safe('late sessions', lateList('care', 'Follow-ups and sessions past their date', CareSession, { status: { $in: ['pending', 'scheduled'] }, targetDate: { $lt: today } }, { targetDate: 1 }, 'patientName patientCode code targetDate assigneeName', (c) => ({ title: patientLabel(c), detail: `${c.code} ${kindOf(c.code)}`, who: c.assigneeName || 'No PCC', since: atIst(c.targetDate), href: `/admin/care-schedule/session/${c._id}` }))),
    safe('late tasks', lateList('task', 'Given tasks past their deadline', DailyTask, { status: { $in: ['open', 'started'] }, dueAt: { $lt: now } }, { dueAt: 1 }, 'title assigneeName givenByName dueAt', (t) => ({ title: t.title, detail: `given by ${t.givenByName}`, who: t.assigneeName, since: t.dueAt, href: '' }))),
  ])).map((x, i) => x || { key: `x${i}`, label: ['Purchase orders not verified', 'Medicines past their ready date', 'Medicines on hold', 'Sessions past their date', 'Tasks past their deadline'][i], count: null, items: [] });
};

// Entries with a red flag that were not sent back (those are counted from the send-back itself).
const wrongIn = (r) => (r.marks || []).filter((m) => flagOf(m) === 'red' && !m.back);

// ---- 3. Mistakes: work that was sent back or marked wrong, by whom and why ----
const mistakesOf = async (from, to, reports, fromDay, toDay) => {
  const range = { $gte: from, $lt: to };
  const inRange = (at) => at && new Date(at) >= from && new Date(at) < to;
  const [pos, jobs, payments, tasks, flags] = await Promise.all([
    safe('rejected po', PurchaseOrder.find({ rejectedAt: range }).select('patientName patientCode poNumber rejectedAt rejectedByName rejectReason createdByName').lean()),
    safe('held jobs', MedicineJob.find({ $or: [{ events: { $elemMatch: { at: range, action: 'Final verification hold' } } }, { returns: { $elemMatch: { at: range } } }] }).select('patientName patientCode poNumber events returns requestedByName stages.key stages.doneByName').lean()),
    safe('cancelled payments', Patient.aggregate([
      { $match: { 'stages.payments.cancelledAt': range } }, { $project: { patientName: 1, patientCode: 1, 'stages.payments': 1 } }, { $unwind: '$stages' }, { $unwind: '$stages.payments' },
      { $match: { 'stages.payments.cancelledAt': range } }, { $project: { patientName: 1, patientCode: 1, p: '$stages.payments' } },
    ])),
    safe('returned tasks', DailyTask.find({ returns: { $elemMatch: { at: range } } }).select('title assigneeName returns').lean()),
    safe('red flags', DailyFlag.find({ kind: 'red', state: { $in: F.COUNTS }, day: { $gte: fromDay, $lte: toDay } }).select('person personName title who day decision source').lean()),
  ]);
  // An entry of a report that became a confirmed Red Flag is listed once, as the Red Flag.
  const flagged = new Set((flags || []).filter((f) => f.source?.report).map((f) => `${f.source.report}|${f.source.key}`));
  const list = [
    ...(pos || []).map((p) => ({ at: p.rejectedAt, who: p.createdByName, what: 'PO sent back', title: patientLabel(p), reason: p.rejectReason, foundBy: p.rejectedByName, href: `/admin/purchase-orders/${p._id}` })),
    ...(jobs || []).flatMap((j) => [
      ...(j.events || []).filter((e) => e.action === 'Final verification hold' && inRange(e.at)).map((e) => ({ at: e.at, who: (j.stages || []).find((s) => s.key === 'pack2')?.doneByName || (j.stages || []).find((s) => s.key === 'prepare')?.doneByName || 'Medicine Department', what: 'Medicine failed the final check', title: patientLabel(j), reason: e.details, foundBy: e.byName, href: `/admin/medicine-jobs/${j._id}` })),
      ...(j.returns || []).filter((r) => inRange(r.at)).map((r) => ({ at: r.at, who: j.requestedByName || 'In Transit', what: 'Medicine request sent back', title: patientLabel(j), reason: r.reason, foundBy: r.byName, href: `/admin/medicine-jobs/${j._id}` })),
    ]),
    ...(payments || []).map(({ _id, patientName, patientCode, p }) => ({ at: p.cancelledAt, who: p.recordedByName, what: 'Payment cancelled', title: patientLabel({ patientName, patientCode }), reason: p.cancellationReason, foundBy: p.cancelledByName, href: `/admin/patients/${_id}` })),
    ...(tasks || []).flatMap((t) => (t.returns || []).filter((r) => inRange(r.at)).map((r) => ({ at: r.at, who: t.assigneeName, what: 'Task sent back', title: t.title, reason: r.note, foundBy: r.byName, href: '' }))),
    ...(flags || []).map((f) => ({ at: f.decision?.at, who: f.personName, what: 'Red Flag, confirmed', title: [f.title, f.who].filter(Boolean).join(', '), reason: f.decision?.note, foundBy: f.decision?.byName, person: String(f.person), day: f.day, href: '' })),
    ...reports.flatMap((r) => [
      ...wrongIn(r).filter((m) => !flagged.has(`${r._id}|${m.key}`)).map((m) => ({ at: m.at, who: r.userName, what: 'Marked wrong in the report', title: m.label, reason: m.note, foundBy: m.byName, person: String(r.user), day: r.day, href: '' })),
      // Entries sent back stay here after they are corrected; a given task is already listed above.
      ...(r.returns || []).flatMap((x) => (x.entries || []).filter((e) => !String(e.key).startsWith('task:')).map((e) => ({ at: x.at, who: r.userName, what: 'Sent back in the report', title: e.label, reason: e.note, foundBy: x.byName, person: String(r.user), day: r.day, href: '' }))),
      ...(r.returns || []).filter((x) => x.whole !== false).map((x) => ({ at: x.at, who: r.userName, what: 'Daily report sent back', title: r.day, reason: x.note, foundBy: x.byName, person: String(r.user), day: r.day, href: '' })),
    ]),
  ].sort((a, b) => new Date(b.at) - new Date(a.at));
  const perName = {}; for (const m of list) { const name = String(m.who || '').trim().toLowerCase(); perName[name] = (perName[name] || 0) + 1; }
  return { total: list.length, list: list.slice(0, 80), perName, incomplete: [pos, jobs, payments, tasks, flags].some((x) => x === null) };
};

// ---- 4. People and 5. the checking ----
const firstSent = (r) => r.revisions?.[0]?.sentAt || r.sentAt;
const firstCheck = (r) => [r.returns?.[0]?.at, r.reviewedAt].filter(Boolean).map((d) => new Date(d)).sort((a, b) => a - b)[0] || null;

const build = async (fromDay, toDay, now) => {
  const today = dayOf(now);
  const days = []; for (let d = fromDay; d <= toDay; d = addDays(d, 1)) days.push(d);
  const from = atIst(fromDay); const to = new Date(atIst(toDay).getTime() + DAY_MS);
  const before = { $gte: new Date(from.getTime() - days.length * DAY_MS), $lt: from };
  const [settings, start, people] = await Promise.all([S.loadSettings(), S.startDay(), S.reporters()]);
  const rule = await S.offRule(settings); // each person's own day off
  const [reports, leaves, tasks] = await Promise.all([
    DailyReport.find({ day: { $gte: fromDay, $lte: toDay } }).select('user userName role day slot summary pending.total pending.today pending.before pending.overdue sentAt late lateByMinutes reviewState reviewedAt reviewedByName marks returns revisions.sentAt').lean(),
    DailyLeave.find({ day: { $gte: fromDay, $lte: toDay } }).select('user day').lean(),
    DailyTask.find({ $or: [{ createdAt: { $gte: from, $lt: to } }, { doneAt: { $gte: from, $lt: to } }, { status: { $in: ['open', 'started', 'done'] } }] }).select('assignee assigneeName givenByName status dueAt doneAt late verifiedAt verifiedByName createdAt returns').lean(),
  ]);
  const at = new Map(reports.map((r) => [`${r.user}|${r.day}|${r.slot}`, r]));
  const away = new Set(leaves.map((l) => `${l.user}|${l.day}`));
  const live = new Map();
  if (toDay === today) {
    for (const p of people) {
      // One person after another: the link to the database is slow, and the numbers are shared with the other screens.
      // eslint-disable-next-line no-await-in-loop
      const [numbers, work, given, open] = await Promise.all([S.liveNumbers(p, today), S.workOf(p, today), S.tasksOf(p, today), S.pendingOf(p, today)]);
      live.set(String(p._id), { ...summaryOf({ numbers, work, tasks: given }, CALL_KEYS, today), open });
    }
  }
  const sum = (list, key) => list.reduce((n, x) => n + (x?.[key] || 0), 0);
  const rows = people.map((p) => {
    const id = String(p._id);
    const perDay = days.map((day) => {
      const eod = at.get(`${id}|${day}|eod`);
      const state = eodState({ report: eod, day, settings, now, off: rule.isOff(day, p), leave: away.has(`${id}|${day}`), before: S.isBefore(day, p, start) });
      const summary = day === today ? live.get(id) : (at.get(`${id}|${day}|close`) || eod)?.summary || null;
      return { day, state, late: Boolean(eod?.late), eod, summary };
    });
    // Still open at the end of the period: now for today, else as the last day ended (or its report was sent).
    const open = toDay === today ? live.get(id)?.open : at.get(`${id}|${toDay}|close`)?.pending || at.get(`${id}|${toDay}|eod`)?.pending;
    const count = (state) => perDay.filter((d) => d.state === state).length;
    const summaries = perDay.map((d) => d.summary).filter(Boolean);
    const own = tasks.filter((t) => String(t.assignee) === id);
    const finished = own.filter((t) => t.doneAt && t.doneAt >= from && t.doneAt < to && t.status !== 'cancelled');
    return {
      id, name: p.name, role: p.role, roleLabel: ROLE_LABELS[p.role] || p.role,
      days: perDay.map(({ day, state, late }) => ({ day, state, late })),
      work: { done: sum(summaries, 'done'), calls: sum(summaries, 'calls'), tookSec: sum(summaries, 'tookSec'), own: sum(summaries, 'own'), known: summaries.length },
      pending: open ? { total: open.total, today: open.today ?? null, before: open.before ?? open.overdue ?? null } : null,
      reports: { sent: perDay.filter((d) => d.eod).length, late: perDay.filter((d) => d.late).length, notSent: count('not_sent'), leave: count('leave') },
      tasks: { done: finished.length, late: finished.filter((t) => t.late).length, overdue: own.filter((t) => ['open', 'started'].includes(t.status) && t.dueAt < now).length },
    };
  });

  const eods = reports.filter((r) => r.slot === 'eod');
  const [mistakes, flagCounts] = await Promise.all([mistakesOf(from, to, eods, fromDay, toDay), safe('flag counts', F.countsOf(fromDay, toDay))]);
  for (const row of rows) row.flags = flagCounts ? flagCounts.get(row.id) || { green: 0, red: 0, checking: 0 } : null;
  for (const row of rows) row.mistakes = mistakes.perName[String(row.name).trim().toLowerCase()] || 0;
  delete mistakes.perName;

  const checked = eods.filter(firstCheck);
  const waiting = eods.filter((r) => !r.reviewState);
  const checkers = new Map();
  const tally = (name, key) => { if (!name) return; const c = checkers.get(name) || { name, verified: 0, sentBack: 0, marks: 0, tasks: 0 }; c[key] += 1; checkers.set(name, c); };
  for (const r of eods) {
    if (r.reviewState === 'verified') tally(r.reviewedByName, 'verified');
    (r.returns || []).forEach((x) => tally(x.byName, 'sentBack'));
    wrongIn(r).forEach((m) => tally(m.byName, 'marks'));
    (r.returns || []).forEach((x) => (x.entries || []).forEach(() => tally(x.byName, 'marks')));
  }
  tasks.filter((t) => t.verifiedAt && t.verifiedAt >= from && t.verifiedAt < to).forEach((t) => tally(t.verifiedByName, 'tasks'));
  const minutes = checked.map((r) => (firstCheck(r) - new Date(firstSent(r))) / 60000).filter((m) => m >= 0);
  const oldest = waiting.map((r) => r.sentAt).filter(Boolean).sort((a, b) => a - b)[0] || null;
  const tasksWaiting = tasks.filter((t) => t.status === 'done');
  const [flow, late, queries] = await Promise.all([business({ $gte: from, $lt: to }, before), lateNow(now), safe('queries', Q.all(from, to))]);
  return {
    from: fromDay, to: toDay, today, days: days.length, startedOn: start, builtAt: now,
    business: flow, late, people: rows, mistakes, queries,
    checking: {
      sent: eods.length, checked: checked.length, waiting: waiting.length, oldestWaiting: oldest, usualMinutes: minutes.length ? round(median(minutes)) : null, slowestMinutes: minutes.length ? round(Math.max(...minutes)) : null,
      waitingList: waiting.map((r) => ({ person: String(r.user), name: r.userName, day: r.day, sentAt: r.sentAt })).sort((a, b) => new Date(a.sentAt) - new Date(b.sentAt)).slice(0, 20),
      checkers: [...checkers.values()].sort((a, b) => (b.verified + b.sentBack) - (a.verified + a.sentBack)),
      tasksWaiting: tasksWaiting.length, tasksOldest: tasksWaiting.map((t) => t.doneAt).filter(Boolean).sort((a, b) => a - b)[0] || null,
    },
  };
};
const overview = (from, to) => cached(`daily|overview|${from}|${to}`, () => build(from, to, new Date()));

module.exports = { overview, build, median };
