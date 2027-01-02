// Daily Work & Reports: reading a person's day and keeping the copies (reports).
const User = require('../models/User');
const CrmAuditLog = require('../models/CrmAuditLog');
const { cached } = require('../utils/readCache');
const { DailySettings, DailyItem, DailyEntry, DailyReport, DailyWork, DailyTask, DailyLeave } = require('./models');
const { METRICS, REPORTING_ROLES, CALL_KEYS } = require('./metrics');
const { dayOf, atIst, rangeOf, weekdayOf, addDays } = require('./time');
const { settingsView, lineOf, unavailableLine, entryAt, lateness, eodOpensAt, summaryOf, groupOf, logOf, carryMarks, offDaysOf, isOffDay } = require('./rules');
const { sheetOf } = require('./sheet');
const { sheetAt, openAt } = require('./late');

const loadSettings = async () => settingsView(await DailySettings.findOne({ key: 'main' }).lean());
// Is the clinic closed on this day (the closed days of the setup)?
const isOff = (day, settings) => settings.weeklyOff.includes(weekdayOf(day));
// A person's own weekly off, where HR has set one on their profile (Employees > Weekly off): { login id -> weekday }.
const ownOffDays = () => cached('daily|own-off', async () => {
  const HrEmployee = require('../hr/models/HrEmployee');
  const rows = await HrEmployee.find({ user: { $ne: null }, weeklyOff: { $ne: null } }).select('user weeklyOff').lean();
  return new Map(rows.map((r) => [String(r.user), r.weeklyOff]));
});
// Who is off on which day: a person with their own weekly off follows that day (and works on the clinic's closed
// day); everyone else follows the closed days of the setup. `own(user)`: does this person have their own day?
const offRule = async (settings) => {
  let own = new Map();
  try { own = await ownOffDays(); } catch (error) { console.error(`Daily reports: the weekly offs kept by HR could not be read: ${error.message}`); }
  const idOf = (user) => String(user?._id || user || '');
  const daysOf = (user) => offDaysOf(settings, own.get(idOf(user)));
  return { daysOf, isOff: (day, user) => isOffDay(day, daysOf(user)), own: (user) => own.has(idOf(user)), any: own.size > 0 };
};
const reporters = () => User.find({ isActive: { $ne: false }, role: { $in: REPORTING_ROLES } }).select('name role createdAt').sort({ name: 1 }).lean();
// The first day this system was used: days before it are not "not sent".
let firstDay = '';
const startDay = async () => {
  if (!firstDay) firstDay = (await DailyReport.findOne({ slot: { $ne: 'close' } }).sort({ day: 1 }).select('day').lean())?.day || '';
  return firstDay || dayOf();
};
const isBefore = (day, user, start) => day < start || Boolean(user.createdAt && day < dayOf(user.createdAt));

// The CRM-recorded work of one person on a day, up to `asOf`. A source that fails is "not available", never 0.
const numbersOf = async (user, day, asOf = new Date()) => {
  const { from, to } = rangeOf(day);
  const ctx = { user: { _id: user._id, name: user.name }, day, from, to: new Date(Math.min(to.getTime(), new Date(asOf).getTime())) };
  const lines = [];
  for (const metric of METRICS[user.role] || []) {
    try {
      // 'due' lists are about the whole day (what was due), whatever the hour of the report.
      // eslint-disable-next-line no-await-in-loop
      const records = await metric.run(metric.group === 'due' ? { ...ctx, to } : ctx);
      if (records) lines.push(lineOf(metric, records, day)); // null: the line does not apply to this person
    } catch (error) {
      console.error(`Daily numbers ${metric.key}: ${error.message}`);
      lines.push(unavailableLine(metric));
    }
  }
  return lines;
};
// The same, shared for a minute between screens (the link to the database is slow).
const liveNumbers = (user, day) => cached(`daily|numbers|${user._id}|${day}`, () => numbersOf(user, day, new Date()));

// The routine items of a person's role with what they ticked, as it read at `asOf`.
const routineOf = async (user, day, asOf = new Date()) => {
  const [items, entries] = await Promise.all([
    DailyItem.find({ role: user.role, isActive: true }).sort({ order: 1, createdAt: 1 }).lean(),
    DailyEntry.find({ user: user._id, day }).lean(),
  ]);
  const byItem = new Map(entries.map((e) => [String(e.item), e]));
  return items.map((it) => ({ item: String(it._id), label: it.label, hint: it.hint, kind: it.kind, ...entryAt(byItem.get(String(it._id)), new Date(asOf)) }));
};

// Work the person wrote down themselves (outside the CRM), and the given tasks they finished on the day.
const workOf = async (user, day, asOf = new Date()) => (await DailyWork.find({ user: user._id, day, removedAt: null, createdAt: { $lte: new Date(asOf) } }).sort({ at: 1 }).lean())
  .map((w) => ({ id: String(w._id), what: w.what, who: w.who, note: w.note, at: w.at, minutes: w.minutes, enteredAt: w.createdAt, edited: w.history.length > 0, proof: w.proof || [] }));
const tasksOf = async (user, day, asOf = new Date()) => {
  const { from, to } = rangeOf(day); const end = new Date(Math.min(to.getTime(), new Date(asOf).getTime()));
  const [done, open] = await Promise.all([
    DailyTask.find({ assignee: user._id, doneAt: { $gte: from, $lt: end }, status: { $in: ['done', 'verified'] } }).sort({ doneAt: 1 }).lean(),
    // Open at that moment: still open now, or finished only after it.
    DailyTask.find({ assignee: user._id, createdAt: { $lt: end }, $or: [{ status: { $in: ['open', 'started'] } }, { status: { $in: ['done', 'verified'] }, doneAt: { $gte: end } }] }).select('title who dueAt createdAt startedAt givenByName').sort({ dueAt: 1 }).lean(),
  ]);
  return {
    done: done.map((t) => ({ id: String(t._id), title: t.title, who: t.who, note: t.doneNote, proof: t.doneProof || [], createdAt: t.createdAt, startedAt: t.startedAt, dueAt: t.dueAt, doneAt: t.doneAt, late: t.late, byName: t.givenByName })),
    open: open.length, overdue: open.filter((t) => t.dueAt < end).length,
    openList: open.slice(0, 50).map((t) => ({ id: String(t._id), title: t.title, who: t.who, createdAt: t.createdAt, startedAt: t.startedAt, dueAt: t.dueAt, byName: t.givenByName })),
  };
};

// First and last action the CRM logged for the person that day, and how many (every save is in the audit log).
const activityOf = async (user, day, asOf = new Date()) => {
  const { from, to } = rangeOf(day);
  const [row] = await CrmAuditLog.aggregate([
    // Ticks and report sends of this system are not counted: the times must show the CRM work itself.
    { $match: { actor: user._id, path: { $not: /^\/api\/daily/ }, occurredAt: { $gte: from, $lt: new Date(Math.min(to.getTime(), new Date(asOf).getTime())) } } },
    { $group: { _id: null, first: { $min: '$occurredAt' }, last: { $max: '$occurredAt' }, actions: { $sum: 1 } } },
  ]);
  return row ? { first: row.first, last: row.last, actions: row.actions } : { first: null, last: null, actions: 0 };
};

// Open work waiting on the person right now, page by page: the same lists as the orange counts of the menu, each item
// placed by the day it came or was due. Work planned for a later day is not shown or counted until its day comes. Steps that wait on someone else are left out. A page that cannot be read is
// named in `unread`, never counted as 0.
const CHAT = '/admin/team-chat'; // private talks: counted for the person only, never in a report
const openWorkOf = async (user, day = dayOf()) => {
  const { PAGES, stepRole, countOf } = require('../controllers/taskCountController');
  const { COLLECTORS, itemsOf } = require('../controllers/myDayController');
  const { splitSteps } = require('../controllers/pendingStepsController');
  const pages = Object.keys(PAGES).filter((page) => PAGES[page].includes(user.role) && COLLECTORS[page] && page !== CHAT);
  const all = []; const unread = []; const more = []; let unlisted = 0;
  for (const page of pages) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const [items, count] = await Promise.all([itemsOf(page, user), countOf(page, user)]);
      for (const section of splitSteps({ page, count: Math.max(Number(count) || 0, items.length), items }, stepRole(user)).filter((x) => x.mine !== false)) {
        const extra = Math.max(0, section.count - section.items.length);
        unlisted += extra;
        if (extra) more.push({ page, step: section.title || '', stepKey: section.step || '', n: extra }); // counted on the page, not listed by name
        for (const i of section.items) all.push({ group: groupOf(i.due, day), page, step: section.title || '', ...(section.step ? { stepKey: section.step } : {}), key: i.key, title: i.title, detail: i.detail, due: i.due || null, since: Boolean(i.waitingSince), ...(i.dayOnly ? { dayOnly: true } : {}), href: i.href });
      }
    } catch (error) {
      console.error(`Open work ${page} of ${user.name}: ${error.message}`);
      unread.push(page);
    }
  }
  const list = all.filter((i) => i.group !== 'later');
  list.sort((a, b) => (a.due ? new Date(a.due) : Infinity) - (b.due ? new Date(b.due) : Infinity));
  const count = (group) => list.filter((i) => i.group === group).length;
  return { total: list.length + unlisted, today: count('today'), before: count('before'), nodate: count('nodate'), unlisted, unread, list, more };
};
// What a report keeps of it: every count, and up to this many names of each kind.
const PENDING_NAMES = 100;
const keptOf = (work) => { const seen = {}; const { more, ...rest } = work; return { ...rest, overdue: work.before, list: work.list.filter((i) => { seen[i.group] = (seen[i.group] || 0) + 1; return seen[i.group] <= PENDING_NAMES; }) }; };
// The open work twice: `full` with every item (the count sheet is made from it), `kept` as a report stores it.
const openOf = async (user, day = dayOf()) => {
  try {
    const full = await openWorkOf(user, day);
    return { full, kept: keptOf(full) };
  } catch (error) {
    console.error(`Daily pending for ${user.name}: ${error.message}`);
    return null;
  }
};
const pendingOf = async (user, day = dayOf()) => (await openOf(user, day))?.kept || null;
// The count sheet of what a report holds. `pending` is the open work with its whole list when there is one.
const sheetFor = (user, day, body, pending) => sheetOf({ role: user.role, day, numbers: body.numbers, routine: body.routine, work: body.work, tasks: body.tasks, pending });

// Everything a report holds, as of a moment.
const NEAR_NOW = 10 * 60000;
const gather = async (user, day, asOf, near = NEAR_NOW) => {
  const now = new Date();
  const isNow = Math.abs(now.getTime() - new Date(asOf).getTime()) < near;
  // A report of today taken after its time (the server was off at the report time): see late.js.
  const late = !isNow && day === dayOf(now) && new Date(asOf) < now;
  const [numbers, routine, work, tasks, activity, open] = await Promise.all([
    numbersOf(user, day, asOf), routineOf(user, day, asOf), workOf(user, day, asOf), tasksOf(user, day, asOf), activityOf(user, day, asOf).catch(() => null), isNow || late ? openOf(user, day) : null,
  ]);
  const body = { numbers, routine, work, tasks };
  const summary = summaryOf(body, CALL_KEYS, day);
  if (late && open) {
    // What is done was read as of the report time. What there was to do cannot be read back, so it is taken from
    // now: the work still open, and the work that got done since the report time (it was still to do then).
    const [numbersNow, tasksNow] = await Promise.all([numbersOf(user, day, now), tasksOf(user, day, now)]);
    const today = { numbers: numbersNow, routine, work, tasks: tasksNow };
    return {
      ...body, activity, summary,
      pending: openAt({ kept: open.kept, log: logOf(today), role: user.role, asOf, day, takenAt: now }),
      sheet: sheetAt(sheetFor(user, day, today, open.full), sheetFor(user, day, body, null), now),
    };
  }
  return { ...body, activity, pending: open?.kept || null, summary, sheet: sheetFor(user, day, body, open?.full || null) };
};

// The system's own report of a slot for one person. Safe to run twice: the second run finds the first copy.
// Told when the system has taken reports by itself, so the open screens can say so (server.js gives the sender).
let tell = null;
const onTaken = (fn) => { tell = fn; };
const takeAuto = async (user, day, slot) => {
  const asOf = atIst(day, slot.time);
  const exists = await DailyReport.findOne({ user: user._id, day, slot: slot.key }).select('_id').lean();
  if (exists) return null;
  const body = await gather(user, day, asOf);
  try {
    return await DailyReport.create({ user: user._id, userName: user.name, role: user.role, day, slot: slot.key, slotLabel: slot.label, auto: true, asOf, takenAt: new Date(), ...body });
  } catch (error) {
    if (error?.code === 11000) return null; // another run made it first
    throw error;
  }
};

// Takes every report that is due and not yet taken (the scheduler calls this each minute; pages call it too, so a
// server that was down at 10:30 still takes the 10:30 report, with the numbers as of 10:30).
let running = null;
const runDue = (now = new Date()) => {
  if (running) return running;
  running = (async () => {
    const settings = await loadSettings();
    const day = dayOf(now);
    const dueSlots = settings.slots.filter((s) => atIst(day, s.time) <= now);
    if (!dueSlots.length) return { taken: 0 };
    // No report is taken of a person on their day off: the clinic's closed day, or their own weekly off.
    const off = await offRule(settings);
    if (isOff(day, settings) && !off.any) return { taken: 0 };
    const users = (await reporters()).filter((u) => !off.isOff(day, u));
    if (!users.length) return { taken: 0 };
    let taken = 0;
    for (const slot of dueSlots) {
      // eslint-disable-next-line no-await-in-loop
      const have = new Set((await DailyReport.find({ day, slot: slot.key }).select('user').lean()).map((r) => String(r.user)));
      let now1 = 0;
      for (const user of users.filter((u) => !have.has(String(u._id)))) {
        // eslint-disable-next-line no-await-in-loop
        if (await takeAuto(user, day, slot)) now1 += 1;
      }
      taken += now1;
      // The whole team's report of this time is in: said once, when the last copy of it is made.
      if (now1 && have.size === 0) { try { tell?.({ day, slot: slot.key, label: slot.label, time: slot.time, people: now1 }); } catch (error) { console.error(`Daily report notice: ${error.message}`); } }
    }
    return { taken };
  })().catch((error) => { console.error(`Daily reports could not be taken: ${error.message}`); return { taken: 0, error: true }; })
    .finally(() => { running = null; });
  return running;
};

// After midnight: the whole day of every person, kept for the overview (a report sent at 19:00 misses later work).
// The last week is completed when copies are missing (the first start, or a server that was off).
const CLOSE_BACK = 7;
let closedFor = ''; let closing = null;
// The copy is made in the night, when nobody works: what is open then is what was left when the day ended. A copy
// made later (the server was off) cannot know it any more.
const NIGHT = 8 * 3600000;
const closeDay = async (user, day) => {
  const asOf = rangeOf(day).to;
  const body = await gather(user, day, asOf, NIGHT);
  await DailyReport.findOneAndUpdate({ user: user._id, day, slot: 'close' }, { $set: { userName: user.name, role: user.role, slotLabel: 'The whole day', auto: true, asOf, takenAt: new Date(), ...body } }, { upsert: true, setDefaultsOnInsert: true });
};
const closeDays = (now = new Date()) => {
  const today = dayOf(now);
  if (closedFor === today) return Promise.resolve({ closed: 0 });
  if (closing) return closing;
  closing = (async () => {
    const users = await reporters();
    let closed = 0;
    for (let back = 1; back <= CLOSE_BACK; back += 1) {
      const day = addDays(today, -back);
      // eslint-disable-next-line no-await-in-loop
      const have = new Set((await DailyReport.find({ day, slot: 'close' }).select('user').lean()).map((r) => String(r.user)));
      for (const user of users.filter((u) => !have.has(String(u._id)) && !(u.createdAt && day < dayOf(u.createdAt)))) {
        // eslint-disable-next-line no-await-in-loop
        await closeDay(user, day); closed += 1;
      }
    }
    closedFor = today;
    return { closed };
  })().catch((error) => { console.error(`Daily reports: a day could not be closed: ${error.message}`); return { closed: 0, error: true }; })
    .finally(() => { closing = null; });
  return closing;
};
// Something of a past day changed (own work added, the report sent late): its whole-day copy is made again.
const closeAgain = (user, day) => (day < dayOf() ? closeDay(user, day).catch((error) => console.error(`Daily close ${day}: ${error.message}`)) : Promise.resolve());

// The person sends (or, after it was sent back or before it is verified, sends again) the end-of-day report.
const sendEod = async (user, { day, remark = '', now = new Date() }) => {
  const settings = await loadSettings();
  const today = dayOf(now);
  const off = (await offRule(settings)).isOff(day, user); // a day off: not asked, but whoever worked may send it at any time
  const opens = eodOpensAt(day, settings);
  if (!off && day === today && now < opens) return { error: `The end-of-day report opens at ${settings.slots.length ? settings.slots[settings.slots.length - 1].time : '12:00'}, after the last report of the day by the system.`, status: 400 };
  const existing = await DailyReport.findOne({ user: user._id, day, slot: 'eod' });
  if (existing?.reviewState === 'verified') return { error: 'This report is verified by the manager and can no longer be changed.', status: 409 };
  const [body, leave] = await Promise.all([gather(user, day, now), DailyLeave.exists({ user: user._id, day })]);
  // A report of an earlier day sent now: what is open now is not what was open then, so it is not kept with it.
  if (day !== today) { body.pending = null; body.sheet = sheetFor(user, day, body, null); }
  const stamp = { remark: String(remark || '').trim().slice(0, 2000), sentAt: now, asOf: now, takenAt: now, ...lateness(day, settings.eod, now, off || Boolean(leave)) };
  if (!existing) {
    const report = await DailyReport.create({ user: user._id, userName: user.name, role: user.role, day, slot: 'eod', slotLabel: 'End-of-day report', auto: false, ...body, ...stamp });
    return { report, first: true };
  }
  // Sent again: the copy that was there is kept as a revision; lateness stays as it was the first time.
  existing.revisions.push({ numbers: existing.numbers, routine: existing.routine, work: existing.work, tasks: existing.tasks, summary: existing.summary, sheet: existing.sheet, remark: existing.remark, sentAt: existing.sentAt, pending: existing.pending, reviewState: existing.reviewState, reviewNote: existing.reviewNote });
  if (existing.reviewState === 'returned') existing.returns.forEach((r) => { if (!r.resentAt) r.resentAt = now; });
  const before = existing.toObject();
  Object.assign(existing, body, { marks: carryMarks(before.marks, logOf(before), logOf(body), now), remark: stamp.remark, sentAt: now, asOf: now, takenAt: now, reviewState: '', reviewNote: '', reviewedBy: null, reviewedByName: '', reviewedAt: null });
  existing.markModified('returns');
  await existing.save();
  return { report: existing, first: false };
};

module.exports = { openOf, sheetFor, onTaken, openWorkOf, loadSettings, isOff, offRule, reporters, numbersOf, liveNumbers, routineOf, workOf, tasksOf, activityOf, pendingOf, gather, takeAuto, runDue, closeDays, closeDay, closeAgain, startDay, isBefore, sendEod };
