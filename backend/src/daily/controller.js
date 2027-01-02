// Daily Work & Reports: the pages' requests.
//   Staff (the reporting roles): their day as a log, work they write down themselves, ticks, the end-of-day report.
//   Admin / Manager: everyone's day, checking the reports (a green or red flag on each entry, verify, send back), leave, the setup.
//   Doctor: reads every day and report, and (with the Admin) the overview.
const mongoose = require('mongoose');
const User = require('../models/User');
const CrmAuditLog = require('../models/CrmAuditLog');
const { asyncHandler } = require('../middleware/errorHandler');
const { ROLES, ROLE_LABELS, isAdminLike } = require('../constants/roles');
const { DailySettings, DailyItem, DailyEntry, DailyReport, DailyWork, DailyLeave } = require('./models');
const { REPORTING_ROLES, CALL_KEYS } = require('./metrics');
const { isDay, isTime, dayOf, atIst, rangeOf, addDays, weekdayOf, clockOf, DAY_MS } = require('./time');
const { totalsOf, eodState, eodOpensAt, logOf, summaryOf, proofProblem, flagOf, allGreen } = require('./rules');
const { filesOf, keptOf, MAX_FILES } = require('./upload');
const { keptSheet, wholeOpen, SHEET_RULES } = require('./sheet');
const { cached } = require('../utils/readCache');
const S = require('./service');
const O = require('./overview');
const T = require('./tasks');
const SUGGESTED = require('./suggested');

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const clean = (value, max) => String(value ?? '').trim().slice(0, max);
const isBoss = (user) => isAdminLike(user);
const canRead = (user) => isBoss(user) || user?.role === ROLES.DOCTOR; // every report, without changing it
const isSenior = (user) => [ROLES.ADMIN, ROLES.DOCTOR].includes(user?.role); // the overview, with the Manager's checking on it
const isReporter = (user) => REPORTING_ROLES.includes(user?.role);
const BACK_DAYS = 2; // a missed day can still be filled and sent this many days later (it is then late)
const changed = (req, userId) => req.app.get('io')?.emit('daily:changed', { user: String(userId || '') });

// What a day or a report holds, ready for the screen: the log has every entry once, the lines only their counts (the
// entries of a line are found in the log by its key); lines that are not in the log keep their own entries.
// The count sheet of a report. One made before the sheet was kept, or under older rules, is worked out from what the report holds.
const storedSheet = keptSheet;
const contentOf = (r) => {
  const body = { numbers: r.numbers || [], routine: r.routine || [], work: r.work || [], tasks: r.tasks || null };
  return {
    sheet: storedSheet(r),
    lines: body.numbers.map(({ items, ...line }) => (line.group === 'due' || line.noLog ? { ...line, items } : line)),
    log: logOf(body), routine: body.routine, work: body.work, tasks: body.tasks, summary: r.summary || summaryOf(body, CALL_KEYS, r.day), pending: r.pending || null,
  };
};
const countsOf = (pending) => { if (!pending) return null; const { list, ...counts } = pending; return counts; }; // without the names
const brief = (r) => (r ? {
  id: String(r._id), slot: r.slot, slotLabel: r.slotLabel, auto: r.auto, asOf: r.asOf, takenAt: r.takenAt, sentAt: r.sentAt, late: r.late, lateByMinutes: r.lateByMinutes,
  reviewState: r.reviewState, reviewNote: r.reviewNote, reviewedByName: r.reviewedByName, reviewedAt: r.reviewedAt, pending: countsOf(r.pending), totals: totalsOf(r), summary: r.summary || null,
  count: r.sheet?.total || null, // today's work done of how many, when the report keeps its count sheet
} : null);
const full = (r) => ({
  ...brief(r), user: String(r.user), userName: r.userName, role: r.role, roleLabel: ROLE_LABELS[r.role] || r.role, day: r.day, ...contentOf(r),
  activity: r.activity || null, remark: r.remark, marks: r.marks || [], returns: r.returns || [],
  revisions: (r.revisions || []).map((v) => ({ sentAt: v.sentAt, remark: v.remark, reviewState: v.reviewState, reviewNote: v.reviewNote, totals: totalsOf(v) })),
});

// One person's day: the log as it reads now, the reports taken and where the end-of-day report stands.
const dayView = async (person, day, now = new Date()) => {
  const today = dayOf(now);
  const settings = await S.loadSettings();
  // The person's day off: the clinic's closed day, or their own weekly off where HR has set one.
  const rule = await S.offRule(settings);
  const off = rule.isOff(day, person);
  const [numbers, routine, work, tasks, activity, reports, recentReports, leaves, start, openNow, closed] = await Promise.all([
    S.liveNumbers(person, day), S.routineOf(person, day, now), S.workOf(person, day, now), S.tasksOf(person, day, now), S.activityOf(person, day, now).catch(() => null),
    DailyReport.find({ user: person._id, day, slot: { $ne: 'close' } }).select('-numbers.items -pending.list').lean(),
    DailyReport.find({ user: person._id, slot: 'eod', day: { $gte: addDays(today, -13), $lte: today } }).select('day reviewState late sentAt').lean(),
    DailyLeave.find({ user: person._id, day: { $gte: addDays(today < day ? today : day, -13) } }).select('day reason byName').lean(),
    S.startDay(),
    day === today ? S.openOf(person, day) : null,
    day === today ? null : DailyReport.findOne({ user: person._id, day, slot: 'close' }).select('pending sheet').lean(),
  ]);
  const bySlot = new Map(reports.map((r) => [r.slot, r]));
  // The sent report is shown entry by entry, so it is read whole.
  const eodReport = bySlot.has('eod') ? await DailyReport.findById(bySlot.get('eod')._id).lean() : null;
  const leaveOn = new Map(leaves.map((l) => [l.day, l]));
  const opensAt = eodOpensAt(day, settings);
  // Past days: what was open when the day ended, or when the report was sent.
  const pending = day === today ? openNow?.kept || null : closed?.pending || eodReport?.pending || null;
  const body = { numbers, routine, work, tasks };
  // Today: counted from everything open now. A past day: as the day ended (its whole-day copy), else from what is kept.
  const sheet = day === today ? S.sheetFor(person, day, body, openNow?.full || null) : closed?.sheet?.rules === SHEET_RULES ? closed.sheet : S.sheetFor(person, day, body, wholeOpen(pending) ? pending : null);
  const inWindow = day <= today && day >= addDays(today, -BACK_DAYS);
  // A report that was sent back can be corrected and sent again, however long the check took.
  const canEdit = (inWindow && eodReport?.reviewState !== 'verified') || eodReport?.reviewState === 'returned';
  const recentByDay = new Map(recentReports.map((r) => [r.day, r]));
  const stateOf = (d, report) => eodState({ report, day: d, settings, now, off: rule.isOff(d, person), leave: leaveOn.has(d), before: S.isBefore(d, person, start) });
  return {
    day, today, isToday: day === today, off, ownOff: off && rule.own(person), weekday: weekdayOf(day), leave: leaveOn.has(day) ? { reason: leaveOn.get(day).reason, byName: leaveOn.get(day).byName } : null,
    person: { id: String(person._id), name: person.name, role: person.role, roleLabel: ROLE_LABELS[person.role] || person.role },
    slots: settings.slots.map((s) => ({ ...s, passed: atIst(day, s.time) <= now, report: brief(bySlot.get(s.key)) })),
    eod: {
      time: settings.eod.time, graceMinutes: settings.eod.graceMinutes, opensAt: clockOf(opensAt), open: off || now >= opensAt, optional: off || leaveOn.has(day),
      state: stateOf(day, eodReport), canSend: canEdit && (off || now >= opensAt), report: eodReport ? full(eodReport) : null,
    },
    live: { ...contentOf({ ...body, pending, day, role: person.role, sheet }), activity }, canEdit,
    suggestions: (SUGGESTED[person.role] || []).map((s) => s.label).filter((label) => !routine.some((r) => r.label.toLowerCase() === label.toLowerCase())), // not what the checklist already asks
    recent: Array.from({ length: 14 }, (_, i) => addDays(today, i - 13)).map((d) => ({ day: d, state: stateOf(d, recentByDay.get(d)), late: Boolean(recentByDay.get(d)?.late) })),
  };
};
const askedDay = (req) => { const today = dayOf(); const day = isDay(req.query.day || req.body?.day) ? (req.query.day || req.body.day) : today; return day > today ? null : day; };
// The day a person may still change: today and the last days before it, until their report is verified; and any day whose
// report was sent back.
const openDay = async (req, res) => {
  if (!isReporter(req.user)) { fail(res, 403, 'Daily work is for the teams that send a daily report.'); return null; }
  const day = askedDay(req);
  const eod = day ? await DailyReport.findOne({ user: req.user._id, day, slot: 'eod' }).select('reviewState').lean() : null;
  if (!day || (day < addDays(dayOf(), -BACK_DAYS) && eod?.reviewState !== 'returned')) { fail(res, 400, 'This day can no longer be changed.'); return null; }
  if (eod?.reviewState === 'verified') { fail(res, 409, 'The report of this day is verified, so it can no longer be changed.'); return null; }
  return day;
};

// @route GET /api/daily/my?day=
const myDay = asyncHandler(async (req, res) => {
  if (!isReporter(req.user)) return fail(res, 403, 'Daily work is for the teams that send a daily report.');
  const day = askedDay(req);
  if (!day) return fail(res, 400, 'A day that has not come yet cannot be opened.');
  S.runDue(); // not waited for
  res.json({ success: true, ...(await dayView(req.user, day)) });
});

// @route GET /api/daily/my/todo   What is waiting on me now: today's work and what is left from before.
const myTodo = asyncHandler(async (req, res) => {
  if (!isReporter(req.user)) return fail(res, 403, 'Daily work is for the teams that send a daily report.');
  const day = dayOf();
  const { COUNTERS } = require('../controllers/taskCountController');
  const [work, chats] = await Promise.all([S.openWorkOf(req.user, day), Promise.resolve(COUNTERS['/admin/team-chat']?.(req.user)).catch(() => 0)]);
  res.json({ success: true, day, ...work, chats: Number(chats) || 0 });
});

// @route PUT /api/daily/my/entries/:itemId   { day, done, count, note }
const saveEntry = asyncHandler(async (req, res) => {
  const day = await openDay(req, res);
  if (!day) return;
  const item = mongoose.isValidObjectId(req.params.itemId) ? await DailyItem.findOne({ _id: req.params.itemId, role: req.user.role, isActive: true }).lean() : null;
  if (!item) return fail(res, 404, 'This routine item was not found.');
  const now = new Date();
  const entry = (await DailyEntry.findOne({ user: req.user._id, day, item: item._id })) || new DailyEntry({ user: req.user._id, day, item: item._id });
  if (req.body.note !== undefined) entry.note = clean(req.body.note, 500);
  if (item.kind === 'count') {
    const count = Math.round(Number(req.body.count));
    if (req.body.count !== undefined) { if (!Number.isFinite(count) || count < 0 || count > 9999) return fail(res, 400, 'Enter a number from 0 to 9999.'); entry.count = count; entry.done = count > 0; }
  } else if (req.body.done !== undefined) { entry.done = Boolean(req.body.done); entry.count = entry.done ? 1 : 0; }
  entry.at = now;
  entry.history.push({ at: now, done: entry.done, count: entry.count });
  if (entry.history.length > 60) entry.history = entry.history.slice(-60);
  await entry.save();
  S.closeAgain(req.user, day);
  res.json({ success: true, entry: { item: String(item._id), done: entry.done, count: entry.count, note: entry.note, at: entry.at } });
});

// Work done outside the CRM, written down by the person: what, for whom, at what time, how many minutes, and the proof
// (a photo or a file, or the details in words).
const readWork = (body, day, proof) => {
  const what = clean(body.what, 200);
  if (what.length < 3) return { error: 'Write what you did.' };
  if (!isTime(body.time)) return { error: 'Give the time you did it, like 11:30.' };
  const at = atIst(day, body.time);
  if (at > new Date(Date.now() + 60000)) return { error: 'This time has not come yet.' };
  const minutes = body.minutes === '' || body.minutes === undefined || body.minutes === null ? 0 : Math.round(Number(body.minutes));
  if (!Number.isFinite(minutes) || minutes < 0 || minutes > 720) return { error: 'The minutes must be a number from 0 to 720.' };
  const note = clean(body.note, 1000);
  if (proof.length > MAX_FILES) return { error: `At most ${MAX_FILES} files can be kept with one entry.` };
  const missing = proofProblem({ files: proof.length, note, what });
  if (missing) return { error: missing };
  return { value: { what, who: clean(body.who, 120), note, at, minutes, proof } };
};
// @route POST /api/daily/my/work   { day, what, who, note, time, minutes } + files `proof`
const addWork = asyncHandler(async (req, res) => {
  const day = await openDay(req, res);
  if (!day) return;
  const { value, error } = readWork(req.body, day, filesOf(req));
  if (error) return fail(res, 400, error);
  if (await DailyWork.countDocuments({ user: req.user._id, day, removedAt: null }) >= 100) return fail(res, 400, 'A day can hold 100 entries.');
  const row = await DailyWork.create({ user: req.user._id, day, ...value });
  S.closeAgain(req.user, day);
  res.status(201).json({ success: true, message: 'Added to your day.', id: String(row._id) });
});
// @route PATCH /api/daily/my/work/:id   the same fields, `keep` (the links of the earlier proof that stays), or { remove: true }. The earlier version is kept.
const changeWork = asyncHandler(async (req, res) => {
  const row = mongoose.isValidObjectId(req.params.id) ? await DailyWork.findOne({ _id: req.params.id, user: req.user._id, removedAt: null }) : null;
  if (!row) return fail(res, 404, 'This entry was not found.');
  req.body.day = row.day; req.query.day = undefined;
  const day = await openDay(req, res);
  if (!day) return;
  if (req.body.remove) row.removedAt = new Date();
  else {
    const { value, error } = readWork(req.body, day, [...keptOf(req.body.keep, row.proof), ...filesOf(req)]);
    if (error) return fail(res, 400, error);
    row.history.push({ what: row.what, who: row.who, note: row.note, at: row.at, minutes: row.minutes, proof: row.toObject().proof || [], changedAt: new Date() });
    Object.assign(row, value);
  }
  await row.save();
  S.closeAgain(req.user, day);
  res.json({ success: true, message: req.body.remove ? 'Entry removed.' : 'Entry changed.' });
});

// @route POST /api/daily/my/eod   { day, remark }
const sendEod = asyncHandler(async (req, res) => {
  const day = await openDay(req, res);
  if (!day) return;
  const result = await S.sendEod(req.user, { day, remark: req.body.remark });
  if (result.error) return fail(res, result.status, result.error);
  if (day !== dayOf() && result.report.pending) { result.report.pending = null; await result.report.save(); }
  changed(req, req.user._id);
  res.status(result.first ? 201 : 200).json({ success: true, message: result.first ? 'End-of-day report sent to the manager.' : 'Report sent again. The earlier copy is kept.', report: full(result.report) });
});

// ---- Admin / Manager (the Doctor reads) ----
// @route GET /api/daily/team?day=
const team = asyncHandler(async (req, res) => {
  const day = askedDay(req);
  if (!day) return fail(res, 400, 'A day that has not come yet cannot be opened.');
  const now = new Date();
  if (day === dayOf(now)) await S.runDue(now);
  const [settings, people, reports, leaves, start, tasksToCheck] = await Promise.all([S.loadSettings(), S.reporters(), DailyReport.find({ day, slot: { $ne: 'close' } }).select('-numbers.items -pending.list -revisions').lean(), DailyLeave.find({ day }).lean(), S.startDay(), T.toCheckCount(req.user).catch(() => 0)]);
  const off = S.isOff(day, settings); // the clinic is closed
  const rule = await S.offRule(settings); // each person's own day off
  const map = new Map(reports.map((r) => [`${r.user}|${r.slot}`, r]));
  const away = new Map(leaves.map((l) => [String(l.user), l]));
  // People who left since still show on the days they reported.
  const known = new Set(people.map((p) => String(p._id)));
  const gone = [...new Map(reports.filter((r) => !known.has(String(r.user))).map((r) => [String(r.user), { _id: r.user, name: r.userName, role: r.role }])).values()];
  const rows = [...people, ...gone].map((p) => {
    const eodReport = map.get(`${p._id}|eod`);
    const latest = eodReport || [...settings.slots].reverse().map((s) => map.get(`${p._id}|${s.key}`)).find(Boolean) || null;
    return {
      id: String(p._id), name: p.name, role: p.role, leave: away.get(String(p._id))?.reason || '',
      slots: settings.slots.map((s) => ({ key: s.key, report: brief(map.get(`${p._id}|${s.key}`)) })),
      eod: { state: eodState({ report: eodReport, day, settings, now, off: rule.isOff(day, p), leave: away.has(String(p._id)), before: S.isBefore(day, p, start) }), report: brief(eodReport), marks: eodReport ? totalsOf(eodReport).marks : 0 },
      latest: latest ? { slotLabel: latest.slotLabel, totals: totalsOf(latest), summary: latest.summary || null, pending: countsOf(latest.pending), count: latest.sheet?.total || null } : null,
    };
  });
  const count = (state) => rows.filter((r) => r.eod.state === state).length;
  res.json({
    success: true, day, today: dayOf(now), off, working: off ? people.filter((p) => !rule.isOff(day, p)).length : 0, weekday: weekdayOf(day),
    slots: settings.slots.map((s) => ({ ...s, passed: atIst(day, s.time) <= now })), eod: settings.eod,
    can: { check: isBoss(req.user), overview: isSenior(req.user) },
    summary: { people: rows.length, waiting: count('waiting'), verified: count('verified'), returned: count('returned'), notSent: count('not_sent'), due: count('due'), leave: count('leave'), late: rows.filter((r) => r.eod.report?.late).length, tasksToCheck },
    roles: REPORTING_ROLES.map((role) => ({ role, label: ROLE_LABELS[role] || role, people: rows.filter((r) => r.role === role) })).filter((g) => g.people.length),
  });
});

// ---- The count sheet of every team on one day (Admin, Manager; the Doctor reads) ----
// The sheets as they are counted right now, one person after another (the link to the database is slow); shared for a minute.
const sheetsNow = (people, day) => cached(`daily|sheets-now|${day}`, async () => {
  const out = {};
  for (const p of people) {
    // eslint-disable-next-line no-await-in-loop
    const [numbers, routine, work, tasks, open] = await Promise.all([S.liveNumbers(p, day), S.routineOf(p, day), S.workOf(p, day), S.tasksOf(p, day), S.openOf(p, day)]);
    out[String(p._id)] = S.sheetFor(p, day, { numbers, routine, work, tasks }, open?.full || null);
  }
  return out;
});
// The kept sheets of one report of the day. A report made before the sheet was kept, or under older rules, gets it now, once.
const sheetsKept = async (day, slot) => {
  const reports = await DailyReport.find({ day, slot }).select('user sheet asOf takenAt sentAt').lean();
  const stale = reports.filter((r) => r.sheet?.rules !== SHEET_RULES).map((r) => r._id);
  const made = new Map();
  if (stale.length) {
    for (const r of await DailyReport.find({ _id: { $in: stale } }).select('user role day numbers routine work tasks pending sheet').lean()) made.set(String(r._id), storedSheet(r));
    await DailyReport.bulkWrite([...made].map(([id, sheet]) => ({ updateOne: { filter: { _id: id, 'sheet.rules': { $ne: SHEET_RULES } }, update: { $set: { sheet } } } }))).catch((error) => console.error(`Daily sheet could not be kept: ${error.message}`));
  }
  return new Map(reports.map((r) => [String(r.user), { sheet: made.get(String(r._id)) || r.sheet, at: r.sentAt || r.asOf }]));
};
const sumOf = (sheets) => {
  const add = (key) => sheets.reduce((n, s) => n + (s.total[key] || 0), 0);
  const todo = add('todo'); const done = add('done');
  return { todo, done, left: add('left'), pct: todo > 0 ? Math.round((done / todo) * 100) : null, oldDone: add('oldDone'), oldLeft: add('oldLeft'), other: add('other') };
};
// @route GET /api/daily/sheet?day=&report=
//   report: a report time of the day (a slot key) | 'eod' the reports people sent | 'now' (today) | 'close' the whole day (a past day)
//   Without it: the newest one there is. Every team with its people; each person's rows are the kinds of their work.
const teamSheet = asyncHandler(async (req, res) => {
  const day = askedDay(req);
  if (!day) return fail(res, 400, 'A day that has not come yet cannot be opened.');
  const now = new Date(); const today = dayOf(now); const isToday = day === today;
  if (isToday) await S.runDue(now);
  const [settings, people, counts, leaves, start, eods] = await Promise.all([
    S.loadSettings(), S.reporters(),
    DailyReport.aggregate([{ $match: { day } }, { $group: { _id: '$slot', n: { $sum: 1 }, at: { $max: '$takenAt' } } }]),
    DailyLeave.find({ day }).select('user').lean(), S.startDay(),
    DailyReport.find({ day, slot: 'eod' }).select('user reviewState').lean(),
  ]);
  const off = S.isOff(day, settings); // the clinic is closed
  const rule = await S.offRule(settings); // each person's own day off
  const taken = new Map(counts.map((c) => [c._id, c]));
  // The reports of the day, as cards: the ones the system takes, the ones people send, and the day as it stands.
  const cards = [
    ...settings.slots.map((s) => ({ key: s.key, kind: 'auto', label: s.label, time: s.time, passed: atIst(day, s.time) <= now, count: taken.get(s.key)?.n || 0, at: taken.get(s.key)?.at || null })),
    { key: 'eod', kind: 'eod', label: 'End-of-day report', time: settings.eod.time, passed: atIst(day, settings.eod.time) <= now, count: taken.get('eod')?.n || 0, at: null },
    isToday ? { key: 'now', kind: 'now', label: 'Right now', time: '', passed: true, count: people.length, at: now } : { key: 'close', kind: 'close', label: 'The whole day', time: '', passed: true, count: taken.get('close')?.n || 0, at: taken.get('close')?.at || null },
  ];
  const asked = String(req.query.report || '');
  const newest = [...cards].reverse().find((c) => c.kind !== 'now' && c.count > 0);
  const chosen = cards.find((c) => c.key === asked) || (isToday ? [...cards].reverse().find((c) => c.kind === 'auto' && c.count > 0) || cards[cards.length - 1] : newest || cards[cards.length - 1]);
  const kept = chosen.kind === 'now' ? null : await sheetsKept(day, chosen.key);
  const live = chosen.kind === 'now' ? await sheetsNow(people, day) : null;
  const away = new Set(leaves.map((l) => String(l.user)));
  const eodOf = new Map(eods.map((r) => [String(r.user), r]));
  const rows = people.map((p) => {
    const id = String(p._id);
    const found = live ? { sheet: live[id], at: now } : kept.get(id);
    return {
      id, name: p.name, role: p.role, sheet: found?.sheet || null, at: found?.at || null,
      state: eodState({ report: eodOf.get(id), day, settings, now, off: rule.isOff(day, p), leave: away.has(id), before: S.isBefore(day, p, start) }),
    };
  });
  const roles = REPORTING_ROLES.map((role) => {
    const list = rows.filter((r) => r.role === role);
    return { role, label: ROLE_LABELS[role] || role, people: list, total: sumOf(list.filter((r) => r.sheet).map((r) => r.sheet)) };
  }).filter((g) => g.people.length);
  res.json({
    success: true, day, today, off, working: off ? people.filter((p) => !rule.isOff(day, p)).length : 0, weekday: weekdayOf(day), cards, report: chosen.key, eodTime: settings.eod.time,
    roles, total: sumOf(rows.filter((r) => r.sheet).map((r) => r.sheet)), people: rows.length, counted: rows.filter((r) => r.sheet).length,
  });
});

const findPerson = async (req, res) => {
  const person = mongoose.isValidObjectId(req.params.id) ? await User.findById(req.params.id).select('name role createdAt').lean() : null;
  if (!person || !isReporter(person)) { fail(res, 404, 'This person was not found in the reporting teams.'); return null; }
  return person;
};
// @route GET /api/daily/person/:id?day=   One person's day, as they see it.
const personDay = asyncHandler(async (req, res) => {
  const day = askedDay(req);
  if (!day) return fail(res, 400, 'A day that has not come yet cannot be opened.');
  const person = await findPerson(req, res);
  if (person) res.json({ success: true, ...(await dayView(person, day)), can: { check: isBoss(req.user) } });
});
// @route GET /api/daily/person/:id/saves?day=   Every single save the CRM logged for the person that day.
const personSaves = asyncHandler(async (req, res) => {
  const day = askedDay(req);
  if (!day) return fail(res, 400, 'A day that has not come yet cannot be opened.');
  const person = await findPerson(req, res);
  if (!person) return;
  const { from, to } = rangeOf(day);
  const rows = await CrmAuditLog.find({ actor: person._id, occurredAt: { $gte: from, $lt: to }, path: { $not: /^\/api\/daily/ } }).sort({ occurredAt: 1 }).limit(1000).select('module action summary occurredAt').lean();
  res.json({ success: true, day, saves: rows.map((r) => ({ at: r.occurredAt, module: r.module, action: r.action, summary: r.summary })) });
});
// @route POST /api/daily/person/:id/leave   { day, reason, remove }   The person was away: no report is asked.
const setLeave = asyncHandler(async (req, res) => {
  const day = isDay(req.body.day) ? req.body.day : dayOf();
  if (day > addDays(dayOf(), 60)) return fail(res, 400, 'Leave can be marked up to 60 days ahead.');
  const person = await findPerson(req, res);
  if (!person) return;
  if (req.body.remove) await DailyLeave.deleteOne({ user: person._id, day });
  else await DailyLeave.findOneAndUpdate({ user: person._id, day }, { $set: { reason: clean(req.body.reason, 200), byName: req.user.name } }, { upsert: true });
  changed(req, person._id);
  res.json({ success: true, message: req.body.remove ? 'Leave removed.' : `${person.name} is marked on leave for this day.` });
});

// @route GET /api/daily/overview?from=&to=   The seniors' page (Admin, Doctor).
const overview = asyncHandler(async (req, res) => {
  const today = dayOf();
  const to = isDay(req.query.to) && req.query.to <= today ? req.query.to : today;
  const from = isDay(req.query.from) && req.query.from <= to ? req.query.from : to;
  if ((atIst(to) - atIst(from)) / DAY_MS > 92) return fail(res, 400, 'Choose at most three months.');
  res.json({ success: true, ...(await O.overview(from, to)) });
});

const findReport = async (req, res) => {
  const report = mongoose.isValidObjectId(req.params.id) ? await DailyReport.findById(req.params.id) : null;
  if (!report) { fail(res, 404, 'This report was not found.'); return null; }
  if (!canRead(req.user) && String(report.user) !== String(req.user._id)) { fail(res, 403, 'This is another person\'s report.'); return null; }
  return report;
};
// @route GET /api/daily/reports/:id
const getReport = asyncHandler(async (req, res) => {
  const report = await findReport(req, res);
  if (report) res.json({ success: true, report: full(report) });
});

// ---- Checking a sent report: a flag on every entry, verify, send back ----
// The report and what can be flagged in it: the id of every entry with its name.
const findChecked = async (req, res) => {
  const report = await findReport(req, res);
  if (!report) return null;
  if (report.slot !== 'eod') { fail(res, 400, 'Only an end-of-day report is checked. The reports during the day are copies taken by the system.'); return null; }
  if (String(report.user) === String(req.user._id)) { fail(res, 403, 'You cannot check your own report.'); return null; }
  return { report, entries: new Map(logOf(report.toObject()).map((r) => [r.id, [r.what, r.title].filter(Boolean).join(': ')])), marks: report.toObject().marks };
};
const keysOf = (value) => [...new Set((Array.isArray(value) ? value : []).map((k) => clean(k, 200)).filter(Boolean))];
const entriesWord = (n) => `${n} ${n === 1 ? 'entry' : 'entries'}`;
const taskIds = (keys) => keys.filter((k) => k.startsWith('task:')).map((k) => k.slice(5));
const setVerified = async (req, report, entries, note) => {
  Object.assign(report, { reviewState: 'verified', reviewNote: note, reviewedBy: req.user._id, reviewedByName: req.user.name, reviewedAt: new Date() });
  // The given tasks among the entries are verified with them, unless one has a red flag.
  await T.verifyFromReport(req, taskIds(report.marks.filter((m) => flagOf(m) === 'green' && entries.has(m.key)).map((m) => m.key)));
};

// @route POST /api/daily/reports/:id/review   { action: 'verify' | 'return', note, keys }
//   verify            the whole report: every entry without a red flag gets a green one
//   return            the whole report goes back, with the red flags in it
//   return + keys     only these entries go back; an entry that has its own reason needs no other
const review = asyncHandler(async (req, res) => {
  const found = await findChecked(req, res);
  if (!found) return;
  const { report, entries, marks } = found;
  const { action } = req.body; const note = clean(req.body.note, 1000); const keys = keysOf(req.body.keys);
  const now = new Date(); const byName = req.user.name;
  if (!['verify', 'return'].includes(action) || (action === 'verify' && keys.length)) return fail(res, 400, 'Choose to verify the report or to send it back.');
  let message;
  if (action === 'verify') {
    const red = new Set(marks.filter((m) => flagOf(m) === 'red').map((m) => m.key));
    const green = new Map(marks.filter((m) => flagOf(m) === 'green').map((m) => [m.key, m]));
    report.marks = [...marks.filter((m) => red.has(m.key)), ...[...entries].filter(([key]) => !red.has(key)).map(([key, label]) => green.get(key) || { key, label, note: '', byName, at: now, flag: 'green' })];
    await setVerified(req, report, entries, note);
    message = red.size ? `Report verified. ${entriesWord(red.size)} kept the red flag.` : 'Report verified. Every entry has a green flag.';
  } else {
    if (keys.length) {
      if (keys.some((k) => !entries.has(k))) return fail(res, 400, 'One of these entries is not in the report any more. Open the report again.');
    } else {
      if (note.length < 3) return fail(res, 400, 'Write what has to be changed, so the person knows what to do.');
      if (report.reviewState === 'returned') return fail(res, 409, 'This report is already sent back. It is waiting for the person to send it again.');
    }
    const old = new Map(marks.map((m) => [m.key, m]));
    const reds = keys.length ? keys : marks.filter((m) => flagOf(m) === 'red').map((m) => m.key);
    const own = (key) => { const m = old.get(key); return flagOf(m) === 'red' && (m.note || '').length >= 3 ? m.note : ''; };
    const back = reds.map((key) => ({ key, label: entries.get(key) || old.get(key)?.label || '', note: own(key) || note }));
    if (back.some((m) => m.note.length < 3)) return fail(res, 400, 'Write what has to be changed, so the person knows what to do.');
    const sent = new Set(reds);
    report.marks = [...marks.filter((m) => !sent.has(m.key)), ...back.map((m) => ({ ...m, byName, at: now, flag: 'red', back: true }))];
    const why = note || `${entriesWord(back.length)} to correct.`;
    Object.assign(report, { reviewState: 'returned', reviewNote: why, reviewedBy: req.user._id, reviewedByName: byName, reviewedAt: now });
    report.returns.push({ at: now, byName, note: why, whole: !keys.length, entries: back });
    await T.returnFromReport(req, back.filter((m) => m.key.startsWith('task:')).map((m) => ({ id: m.key.slice(5), note: m.note })));
    message = keys.length ? `${entriesWord(keys.length)} sent back to ${report.userName}.` : `Report sent back to ${report.userName}.`;
  }
  await report.save();
  changed(req, report.user);
  res.json({ success: true, message, report: full(report) });
});

// @route POST /api/daily/reports/:id/marks   { keys, flag: 'green' | 'red' | '', note }
// The flag of one or many entries: green = correct, red = wrong (the reason is optional), '' takes the flag away.
// When the last entry turns green, the whole report is verified by itself.
const mark = asyncHandler(async (req, res) => {
  const found = await findChecked(req, res);
  if (!found) return;
  const { report, entries, marks } = found;
  const { flag } = req.body; const keys = keysOf(req.body.keys); const note = clean(req.body.note, 500);
  if (!['green', 'red', ''].includes(flag) || !keys.length) return fail(res, 400, 'Choose the entries and a green or a red flag.');
  if (report.reviewState === 'verified') return fail(res, 409, 'This report is verified. Send it back first to change a flag.');
  const old = new Map(marks.map((m) => [m.key, m]));
  if (keys.some((k) => !entries.has(k) && !old.has(k))) return fail(res, 400, 'This entry is not in the report.');
  const now = new Date(); const set = new Set(keys);
  const next = (key) => {
    const was = old.get(key);
    const made = { key, label: entries.get(key) || was.label, note: '', byName: req.user.name, at: now, flag };
    // A red flag that is already there only gets its reason; an entry that was sent back stays sent back.
    return flag === 'red' && flagOf(was) === 'red' ? { ...was, note: note || was.note } : { ...made, note: flag === 'red' ? note : '' };
  };
  report.marks = [...marks.filter((m) => !set.has(m.key)), ...(flag ? keys.map(next) : [])];
  const verified = allGreen([...entries.keys()], report.marks);
  if (verified) await setVerified(req, report, entries, '');
  await report.save();
  changed(req, report.user);
  const message = verified ? 'Every entry has a green flag, so the report is verified.' : !flag ? 'Flag removed.' : flag === 'green' ? `${entriesWord(keys.length)} verified.` : `${entriesWord(keys.length)} marked red.`;
  res.json({ success: true, message, verified, report: full(report) });
});

// ---- Setup (Admin / Manager) ----
const itemView = (i) => ({ id: String(i._id), role: i.role, label: i.label, hint: i.hint, kind: i.kind, order: i.order, isActive: i.isActive });
// @route GET /api/daily/setup
const getSetup = asyncHandler(async (req, res) => {
  const [settings, items] = await Promise.all([S.loadSettings(), DailyItem.find({}).sort({ order: 1, createdAt: 1 }).lean()]);
  res.json({
    success: true, settings,
    roles: REPORTING_ROLES.map((role) => ({
      role, label: ROLE_LABELS[role] || role, items: items.filter((i) => i.role === role).map(itemView),
      suggested: (SUGGESTED[role] || []).filter((s) => !items.some((i) => i.role === role && i.label.toLowerCase() === s.label.toLowerCase())),
    })),
  });
});

// @route PUT /api/daily/setup/settings   { slots: [{ key, label, time }], eod: { time, graceMinutes }, weeklyOff: [n] }
const saveSettings = asyncHandler(async (req, res) => {
  const slots = (Array.isArray(req.body.slots) ? req.body.slots : []).map((s) => ({ key: /^[a-z0-9_]{1,20}$/.test(s?.key || '') && s.key !== 'eod' ? s.key : `t${String(s?.time || '').replace(':', '')}`, label: clean(s?.label, 60), time: String(s?.time || '') }));
  if (slots.length > 4) return fail(res, 400, 'At most four reports can be taken during the day.');
  if (slots.some((s) => !isTime(s.time) || !s.label)) return fail(res, 400, 'Every report needs a name and a time like 10:30.');
  if (new Set(slots.map((s) => s.time)).size !== slots.length || new Set(slots.map((s) => s.key)).size !== slots.length) return fail(res, 400, 'Two reports cannot have the same time.');
  const eodTime = String(req.body.eod?.time || '');
  const grace = Math.round(Number(req.body.eod?.graceMinutes));
  if (!isTime(eodTime)) return fail(res, 400, 'Give the end-of-day time like 19:00.');
  if (!Number.isFinite(grace) || grace < 0 || grace > 600) return fail(res, 400, 'The extra time before a report is late must be 0 to 600 minutes.');
  if (slots.some((s) => s.time >= eodTime)) return fail(res, 400, 'The reports during the day must be before the end-of-day time.');
  const weeklyOff = [...new Set((Array.isArray(req.body.weeklyOff) ? req.body.weeklyOff : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))];
  if (weeklyOff.length > 6) return fail(res, 400, 'At least one day of the week must be a working day.');
  await DailySettings.findOneAndUpdate({ key: 'main' }, { $set: { slots: slots.sort((a, b) => a.time.localeCompare(b.time)), eod: { time: eodTime, graceMinutes: grace }, weeklyOff, updatedByName: req.user.name } }, { upsert: true, setDefaultsOnInsert: true });
  res.json({ success: true, message: 'Report times saved. They apply from the next report.', settings: await S.loadSettings() });
});

// @route POST /api/daily/setup/items   { role, label, hint, kind }   or { role, suggested: true } to add the suggested ones
const addItem = asyncHandler(async (req, res) => {
  const role = String(req.body.role || '');
  if (!REPORTING_ROLES.includes(role)) return fail(res, 400, 'Choose the team this item is for.');
  const last = await DailyItem.findOne({ role }).sort({ order: -1 }).select('order').lean();
  let order = (last?.order || 0) + 1;
  if (req.body.suggested) {
    const have = new Set((await DailyItem.find({ role }).select('label').lean()).map((i) => i.label.toLowerCase()));
    const fresh = (SUGGESTED[role] || []).filter((s) => !have.has(s.label.toLowerCase()));
    // eslint-disable-next-line no-plusplus
    const made = await DailyItem.insertMany(fresh.map((s) => ({ role, label: s.label, hint: s.hint || '', kind: s.kind, order: order++, createdByName: req.user.name })));
    return res.status(201).json({ success: true, message: made.length ? `${made.length} suggested item(s) added.` : 'The suggested items are already there.', items: made.map(itemView) });
  }
  const label = clean(req.body.label, 160);
  if (label.length < 3) return fail(res, 400, 'Write what the item is, in a few words.');
  if (await DailyItem.exists({ role, label: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') })) return fail(res, 409, 'This team already has an item with this name.');
  const item = await DailyItem.create({ role, label, hint: clean(req.body.hint, 300), kind: req.body.kind === 'count' ? 'count' : 'tick', order, createdByName: req.user.name });
  res.status(201).json({ success: true, message: 'Item added. The team sees it from now.', item: itemView(item) });
});

// @route PATCH /api/daily/setup/items/:id   { label, hint, isActive, move: -1 | 1 }
// The kind (tick / count) is not changed after an item is made: its past entries would stop making sense.
const updateItem = asyncHandler(async (req, res) => {
  const item = mongoose.isValidObjectId(req.params.id) ? await DailyItem.findById(req.params.id) : null;
  if (!item) return fail(res, 404, 'This routine item was not found.');
  if (req.body.label !== undefined) { const label = clean(req.body.label, 160); if (label.length < 3) return fail(res, 400, 'Write what the item is, in a few words.'); item.label = label; }
  if (req.body.hint !== undefined) item.hint = clean(req.body.hint, 300);
  if (req.body.isActive !== undefined) item.isActive = Boolean(req.body.isActive);
  if ([1, -1].includes(Number(req.body.move))) {
    const list = await DailyItem.find({ role: item.role }).sort({ order: 1, createdAt: 1 });
    const at = list.findIndex((i) => String(i._id) === String(item._id));
    const to = at + Number(req.body.move);
    if (to >= 0 && to < list.length) {
      [list[at], list[to]] = [list[to], list[at]];
      await Promise.all(list.map((i, index) => (String(i._id) === String(item._id) ? null : DailyItem.updateOne({ _id: i._id }, { $set: { order: index + 1 } }))));
      item.order = to + 1;
    }
  }
  item.updatedByName = req.user.name;
  await item.save();
  res.json({ success: true, message: 'Item saved.', item: itemView(item) });
});

module.exports = { teamSheet, canRead, isSenior, myDay, myTodo, saveEntry, addWork, changeWork, sendEod, team, personDay, personSaves, setLeave, overview, getReport, review, mark, getSetup, saveSettings, addItem, updateItem, isBoss };
