const mongoose = require('mongoose');
const { asyncHandler } = require('../../../../middleware/errorHandler');
const { logActivity } = require('../../../services/activity');
const { loadSettings } = require('../../../services/people');
const { isHrAdminLevel } = require('../../../utils/access');
const input = require('../../../utils/input');
const { storedPath, sendHrFile } = require('../../../utils/upload');
const { today: todayOf } = require('../../../utils/dates');
const { PROOF_TYPES, AUTO_CHECKS } = require('../library');
const { HrOpsTask, HrOpsTick, HrOpsEod, HrOpsTodo } = require('../models/tasks');
const S = require('../service');
const R = require('../rules');
const D = require('../dayReport');

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const FREQ_NAMES = { d: 'Today', w: 'This week', m: 'This month' };
const isAdmin = (req) => isHrAdminLevel(req.hr.level);
const meAsMember = (req) => ({ id: String(req.user._id), name: req.user.name, role: req.user.role, level: S.levelOfRole(req.user.role) });

// What a tick shows beside the task.
const tagOf = (task, tick, connected) => {
  if (task.auto && connected) return 'Checked by system';
  // No proof is asked any more: an unticked task carries no tag.
  if (!tick) return '';
  return { auto: 'Done', system: 'Checked by system', pending: 'Spot check pending', pass: 'Verified', fail: 'Failed check' }[tick.verdict] || '';
};
const tickView = (tick) => (tick ? {
  id: String(tick._id), verdict: tick.verdict, proofType: tick.proofType, proof: tick.proof, hasFile: Boolean(tick.file), fileName: tick.fileName,
  why: tick.why, at: tick.at, verifyNote: tick.verifyNote, verifiedByName: tick.verifiedByName, undone: tick.undone,
} : null);

// Ticks the system-checked tasks of today whose test is true (they are kept, so the history stays).
const settleAuto = async (member, tasks, ctx) => {
  const results = {};
  for (const task of tasks.filter((t) => t.auto && t.freq === 'd')) {
    const value = task.auto === 'att' && ctx.attendance ? D.attendanceDone(ctx.attendance)
      : await S.autoCheckToday(task.auto, { userId: member.id, settings: ctx.settings, config: ctx.config, day: ctx.day, nowMin: ctx.nowMin, evidence: ctx.evidence });
    results[task.auto] = value;
    if (value === true) {
      await HrOpsTick.updateOne(
        { task: task._id, user: member.id, period: ctx.day },
        { $setOnInsert: { taskText: task.text, userName: member.name, day: ctx.day, at: new Date(), proofType: 'system', proof: 'Verified from system data', verdict: 'system', why: 'System check' } },
        { upsert: true }
      ).catch(() => {});
    }
  }
  return results;
};

// The day of one person: tasks by period with their ticks, and how much is done.
const dayOf = async (member, ctx) => {
  const tasks = await S.tasksFor(member.level);
  ctx.evidence = await S.evidenceFor({ userId: member.id, from: R.monthStart(ctx.day), to: ctx.day, settings: ctx.settings, config: ctx.config, now: ctx.day, nowMin: ctx.nowMin });
  const autoResults = await settleAuto(member, tasks, ctx);
  const periods = { d: R.periodKey('d', ctx.day), w: R.periodKey('w', ctx.day), m: R.periodKey('m', ctx.day) };
  const ticks = await HrOpsTick.find({ user: member.id, period: { $in: Object.values(periods) } }).lean();
  const tickOf = (task) => ticks.find((t) => String(t.task) === String(task._id) && t.period === periods[task.freq]) || null;
  const groups = { d: [], w: [], m: [] };
  for (const task of tasks) {
    const connected = !task.auto || autoResults[task.auto] !== null;
    const tick = tickOf(task);
    const done = Boolean(tick && !tick.undone && tick.verdict !== 'fail') || (connected && task.auto && task.freq === 'd' && autoResults[task.auto] === true);
    groups[task.freq].push({
      id: String(task._id), text: task.text, group: task.group, freq: task.freq, auto: task.auto, autoText: AUTO_CHECKS[task.auto] || '', connected,
      // Not from the starter duty list: a repeating task the HR Admin added for the HR role (shown with the assigned tasks).
      assigned: !task.key, givenBy: task.key ? '' : task.createdByName || '',
      // A system task whose source is not connected yet is ticked by hand with a short note.
      proof: task.auto && !connected ? 'note' : task.auto ? 'system' : task.proof,
      proofName: PROOF_TYPES[task.auto && !connected ? 'note' : task.proof]?.name || '', prompt: PROOF_TYPES[task.auto && !connected ? 'note' : task.proof]?.prompt || '',
      done, tick: tickView(tick), tag: tagOf(task, tick, task.auto && connected),
    });
  }
  const count = (list) => ({ done: list.filter((t) => t.done).length, total: list.length });
  // The system checks behind the daily tasks: what each reads and where it stands now.
  const checks = D.checksOf(groups.d, ctx);
  return { member, periods, tasks: groups, counts: { d: count(groups.d), w: count(groups.w), m: count(groups.m) }, checks };
};

const context = async () => ({ settings: await loadSettings(), config: await S.loadConfig(), day: todayOf(), nowMin: R.minutesNow() });
// The same, with today's attendance register in numbers (read once for the whole request).
const dayContext = async () => { const ctx = await context(); ctx.attendance = await D.attendanceOf(ctx.day, ctx.settings); return ctx; };
const eodView = (e) => ({ id: String(e._id), userName: e.userName, day: e.day, done: e.done, blockers: e.blockers, tomorrow: e.tomorrow, at: e.at || null, summary: e.summary || null });

// @route GET /api/hr/ops/my-day?user=<HR login id>   (another person's day: HR Admin / Super Admin only)
const getMyDay = asyncHandler(async (req, res) => {
  const ctx = await dayContext();
  const logins = await S.hrLogins();
  let member = null;
  if (req.query.user && req.query.user !== String(req.user._id)) {
    if (!isAdmin(req)) return fail(res, 403, 'You can open only your own day');
    member = logins.find((l) => l.id === String(req.query.user)) || null;
    if (!member) return fail(res, 404, 'This person is not in the HR team');
  } else if (S.levelOfRole(req.user.role) === 'staff') {
    member = meAsMember(req);
  }
  const day = member ? await dayOf(member, ctx) : null;
  const own = Boolean(member && member.id === String(req.user._id));

  // Assigned tasks: the HR Admin and the Super Admin see everyone's (or the opened person's); the HR role its own.
  const todos = await D.listTodos(isAdmin(req) ? (member ? { assignee: member.id } : {}) : { assignee: req.user._id }, ctx.day);
  const eodFilter = isAdmin(req) ? (member ? { user: member.id } : {}) : { user: req.user._id };
  const eods = await HrOpsEod.find(eodFilter).sort({ day: -1, at: -1 }).limit(8).lean();
  const todayEod = member ? await HrOpsEod.findOne({ user: member.id, day: ctx.day }).lean() : null;

  // Team completion today (HR Admin / Super Admin): each HR login's daily tasks.
  let team = [];
  if (isAdmin(req)) {
    for (const login of logins) {
      const d = login.id === member?.id ? day : await dayOf(login, { ...ctx });
      team.push({ id: login.id, name: login.name, level: login.level, done: d.counts.d.done, total: d.counts.d.total, eod: Boolean(await HrOpsEod.exists({ user: login.id, day: ctx.day })) });
    }
  }
  res.json({
    success: true, day: ctx.day, weekday: R.isWorkingDay(ctx.day, ctx.settings), member, own, can: { tick: own, manageTasks: isAdmin(req), assignAnyone: isAdmin(req) },
    tasks: day?.tasks || { d: [], w: [], m: [] }, counts: day?.counts || null, checks: day?.checks || [], freqNames: FREQ_NAMES,
    todos,
    eods: eods.map(eodView),
    todayEod: todayEod ? { done: todayEod.done, blockers: todayEod.blockers, tomorrow: todayEod.tomorrow, at: todayEod.at || null } : null,
    team, logins, proofTypes: PROOF_TYPES,
  });
});

// @route POST /api/hr/ops/my-day/ticks   { task, value } (+ file)   Tick one of my own tasks with its proof.
const tick = asyncHandler(async (req, res) => {
  const level = S.levelOfRole(req.user.role);
  if (level !== 'staff') return fail(res, 403, 'The daily checklist is the HR role\'s. The HR Admin reads it in HR Team Work.');
  if (!mongoose.isValidObjectId(req.body?.task)) return fail(res, 400, 'Choose the task');
  const task = await HrOpsTask.findOne({ _id: req.body.task, active: true }).lean();
  if (!task || task.forLevel !== level) return fail(res, 404, 'This task is not on your list');
  const ctx = await context();
  // No proof of work is asked any more (asked 2026-12-11): a tick is just done, with no spot check.
  if (task.auto) {
    const evidence = await S.evidenceFor({ userId: String(req.user._id), from: ctx.day, to: ctx.day, settings: ctx.settings, config: ctx.config, now: ctx.day, nowMin: ctx.nowMin });
    const connected = (await S.autoCheckToday(task.auto, { userId: String(req.user._id), settings: ctx.settings, config: ctx.config, day: ctx.day, nowMin: ctx.nowMin, evidence })) !== null;
    if (connected) return fail(res, 400, 'This task ticks itself when the system sees the work done.');
  }
  const period = R.periodKey(task.freq, ctx.day);
  const existing = await HrOpsTick.findOne({ task: task._id, user: req.user._id, period });
  if (existing && !existing.undone) return fail(res, 400, 'This task is already ticked');

  // An optional note with the tick (asked 2026-12-11: "tick mark karke bas note, note required nahi").
  const why = '';
  const note = input.text(req.body?.note ?? req.body?.value, 300);
  const fields = {
    taskText: task.text, userName: req.user.name, day: ctx.day, at: new Date(), proofType: note ? 'note' : 'none', proof: note,
    file: '', fileName: '',
    verdict: 'auto', why, burst: false, verifiedByName: '', verifiedBy: null, verifiedAt: null, verifyNote: '', undone: false,
  };
  const saved = existing ? Object.assign(existing, fields) : new HrOpsTick({ task: task._id, user: req.user._id, period, ...fields });
  await saved.save();
  logActivity(req, { area: 'my-day', action: 'Task ticked', text: `Ticked: ${task.text.slice(0, 120)}${why ? ` (${why.toLowerCase()})` : ''}`, refType: 'task', refId: task._id });
  res.status(201).json({ success: true, tick: tickView(saved.toObject()), spotCheck: why });
});

// @route DELETE /api/hr/ops/my-day/ticks/:task   Untick one of my own tasks (this period).
const untick = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.task)) return fail(res, 404, 'Task not found');
  const task = await HrOpsTask.findById(req.params.task).lean();
  if (!task) return fail(res, 404, 'Task not found');
  const period = R.periodKey(task.freq, todayOf());
  const found = await HrOpsTick.findOne({ task: task._id, user: req.user._id, period });
  if (!found || found.undone) return fail(res, 400, 'This task is not ticked');
  if (found.verdict === 'system') return fail(res, 400, 'This task was ticked by the system and stays ticked');
  if (found.verdict === 'pass' && !isAdmin(req)) return fail(res, 403, 'Verified tasks can be reopened only by the HR Admin or the Super Admin');
  if (found.verdict === 'pass' || found.verdict === 'pending') { found.undone = true; await found.save(); } else await found.deleteOne();
  logActivity(req, { area: 'my-day', action: 'Task unticked', text: `Unticked: ${task.text.slice(0, 120)}`, refType: 'task', refId: task._id });
  res.json({ success: true });
});

// @route GET /api/hr/ops/my-day/ticks/:id/file   The proof file (its owner, the HR Admin, the Super Admin).
const tickFile = asyncHandler(async (req, res) => {
  const found = mongoose.isValidObjectId(req.params.id) ? await HrOpsTick.findById(req.params.id).lean() : null;
  if (!found || !found.file) return fail(res, 404, 'File not found');
  if (String(found.user) !== String(req.user._id) && !isAdmin(req)) return fail(res, 403, 'You cannot open this file');
  return sendHrFile(res, found.file);
});

// @route GET /api/hr/ops/my-day/report?user=   The day report as the system counts it right now (shown before the
// end-of-day report is sent). Another person's: HR Admin / Super Admin only.
const getReport = asyncHandler(async (req, res) => {
  let member = null;
  if (req.query.user && req.query.user !== String(req.user._id)) {
    if (!isAdmin(req)) return fail(res, 403, 'You can open only your own day');
    member = (await S.hrLogins()).find((l) => l.id === String(req.query.user)) || null;
  } else if (S.levelOfRole(req.user.role) === 'staff') member = meAsMember(req);
  if (!member) return fail(res, 404, 'This person is not in the HR team');
  const ctx = await dayContext();
  const data = await dayOf(member, ctx);
  res.json({ success: true, report: await D.buildDayReport({ member, data, ctx }) });
});

// @route POST /api/hr/ops/my-day/eod   { done, blockers, tomorrow }   My end-of-day report (changed again the same day).
// The system's own count of the day (checklist, attendance, rounds, calls, assigned tasks, actions) is kept with it.
const saveEod = asyncHandler(async (req, res) => {
  if (S.levelOfRole(req.user.role) !== 'staff') return fail(res, 403, 'The end-of-day report is sent by HR to the HR Admin. The HR Admin reads it in HR Team Work.');
  const done = input.longText(req.body?.done, 2000);
  if (done.length < 10) return fail(res, 400, 'Write what you finished today (at least 10 characters)');
  const day = todayOf();
  const saved = await HrOpsEod.findOneAndUpdate(
    { user: req.user._id, day },
    { $set: { userName: req.user.name, done, blockers: input.longText(req.body?.blockers, 1000), tomorrow: input.longText(req.body?.tomorrow, 1000), at: new Date() } },
    { new: true, upsert: true, runValidators: true }
  ).lean();
  // Counted after the report is saved, so "end-of-day report" itself reads as done.
  let summary = null;
  try {
    const ctx = await dayContext();
    const member = meAsMember(req);
    summary = await D.buildDayReport({ member, data: await dayOf(member, ctx), ctx });
    await HrOpsEod.updateOne({ _id: saved._id }, { $set: { summary } });
  } catch { /* the written report is saved even when the numbers could not be counted */ }
  logActivity(req, { area: 'my-day', action: 'End-of-day report', text: `End-of-day report for ${day}`, refType: 'eod', refId: saved._id });
  res.json({ success: true, report: { done: saved.done, blockers: saved.blockers, tomorrow: saved.tomorrow }, summary });
});

// @route POST /api/hr/ops/todos   { text, assignee, due, priority }   The HR role gives tasks to itself only.
const createTodo = asyncHandler(async (req, res) => {
  const text = input.text(req.body?.text, 500);
  if (text.length < 3) return fail(res, 400, 'Write what needs to be done');
  const assigneeId = String(req.body?.assignee || req.user._id);
  if (!isAdmin(req) && assigneeId !== String(req.user._id)) return fail(res, 403, 'You can add tasks for yourself only');
  const logins = await S.hrLogins();
  const assignee = logins.find((l) => l.id === assigneeId);
  if (!assignee) return fail(res, 400, 'Choose someone in the HR team');
  const due = input.day(req.body?.due);
  if (due === undefined) return fail(res, 400, 'Enter a valid due date');
  const priority = req.body?.priority === 'High' ? 'High' : 'Normal';
  const todo = await HrOpsTodo.create({ text, assignee: assignee.id, assigneeName: assignee.name, due, priority, createdBy: req.user._id, createdByName: req.user.name });
  logActivity(req, { area: 'my-day', action: 'Task added', text: `Task for ${assignee.name}: ${text.slice(0, 120)}`, refType: 'todo', refId: todo._id });
  res.status(201).json({ success: true, id: String(todo._id) });
});

// @route PATCH /api/hr/ops/todos/:id   { progress: 0-100, note }  or  { status: open | done | cancelled }
// The person it was given to moves its progress (100 = done); every move is kept with its time and note.
const updateTodo = asyncHandler(async (req, res) => {
  const todo = mongoose.isValidObjectId(req.params.id) ? await HrOpsTodo.findById(req.params.id) : null;
  if (!todo) return fail(res, 404, 'Task not found');
  if (String(todo.assignee) !== String(req.user._id) && !isAdmin(req)) return fail(res, 403, 'This task belongs to someone else');
  const body = req.body || {};
  const now = new Date();
  const move = (progress, note) => {
    todo.progress = progress;
    todo.status = progress >= 100 ? 'done' : 'open';
    todo.doneAt = progress >= 100 ? now : null;
    if (progress > 0 && !todo.startedAt) todo.startedAt = now;
    todo.updates.push({ at: now, byName: req.user.name, progress, note });
    if (todo.updates.length > 40) todo.updates.splice(0, todo.updates.length - 40);
  };
  let action;
  if (body.progress !== undefined && body.progress !== null && body.progress !== '') {
    const progress = Number(body.progress);
    if (!Number.isInteger(progress) || progress < 0 || progress > 100) return fail(res, 400, 'Progress is a whole number from 0 to 100');
    if (todo.status === 'cancelled') return fail(res, 409, 'This task was cancelled');
    move(progress, input.text(body.note, 300));
    action = progress >= 100 ? 'Task done' : `Task at ${progress}%`;
  } else {
    const status = body.status;
    if (!['open', 'done', 'cancelled'].includes(status)) return fail(res, 400, 'Choose the new status');
    if (status === 'cancelled') {
      if (!isAdmin(req) && String(todo.createdBy) !== String(req.user._id)) return fail(res, 403, 'Only the person who gave this task, the HR Admin or the Super Admin can cancel it');
      todo.status = 'cancelled'; todo.doneAt = null;
    } else move(status === 'done' ? 100 : (todo.progress >= 100 ? 0 : todo.progress || 0), input.text(body.note, 300));
    action = status === 'done' ? 'Task done' : status === 'cancelled' ? 'Task cancelled' : 'Task reopened';
  }
  todo.updatedByName = req.user.name;
  await todo.save();
  logActivity(req, { area: 'my-day', action, text: todo.text.slice(0, 150), refType: 'todo', refId: todo._id });
  res.json({ success: true, todo: D.todoView(todo.toObject()) });
});

// ---- the task library (HR Admin / Super Admin) ----
const readTask = (body = {}, partial = false) => {
  const value = {};
  if (!partial || body.text !== undefined) { const text = input.longText(body.text, 600); if (text.length < 5) return { error: 'Write the task (at least 5 characters)' }; value.text = text; }
  if (!partial || body.freq !== undefined) { if (!['d', 'w', 'm'].includes(body.freq)) return { error: 'Choose how often: daily, weekly or monthly' }; value.freq = body.freq; }
  if (!partial || body.forLevel !== undefined) { if (!['staff', 'admin'].includes(body.forLevel)) return { error: 'Choose who does it' }; value.forLevel = body.forLevel; }
  if (!partial || body.proof !== undefined) { if (!PROOF_TYPES[body.proof]) return { error: 'Choose the proof asked when ticking' }; value.proof = body.proof; }
  if (!partial || body.group !== undefined) value.group = input.text(body.group, 60) || 'General';
  if (body.active !== undefined) value.active = body.active === true || body.active === 'true';
  return Object.keys(value).length ? { value } : { error: 'Nothing to save' };
};
// @route GET /api/hr/ops/tasks
const listTasks = asyncHandler(async (req, res) => {
  await S.ensureTasks();
  const tasks = await HrOpsTask.find({ auto: { $ne: S.RETIRED_AUTO } }).sort({ forLevel: -1, order: 1, createdAt: 1 }).lean();
  res.json({ success: true, tasks: tasks.map((t) => ({ id: String(t._id), text: t.text, freq: t.freq, group: t.group, proof: t.proof, auto: t.auto, autoText: AUTO_CHECKS[t.auto] || '', forLevel: t.forLevel, active: t.active !== false, starter: Boolean(t.key) })), proofTypes: PROOF_TYPES });
});
// @route POST /api/hr/ops/tasks
const createTask = asyncHandler(async (req, res) => {
  const { value, error } = readTask(req.body);
  if (error) return fail(res, 400, error);
  const last = await HrOpsTask.findOne({}).sort({ order: -1 }).select('order').lean();
  const task = await HrOpsTask.create({ ...value, order: (last?.order || 0) + 1, createdByName: req.user.name });
  logActivity(req, { area: 'my-day', action: 'Recurring task added', text: task.text.slice(0, 150), refType: 'task', refId: task._id });
  res.status(201).json({ success: true, id: String(task._id) });
});
// @route PATCH /api/hr/ops/tasks/:id   (switching off keeps its history)
const updateTask = asyncHandler(async (req, res) => {
  const task = mongoose.isValidObjectId(req.params.id) ? await HrOpsTask.findById(req.params.id) : null;
  if (!task) return fail(res, 404, 'Task not found');
  const { value, error } = readTask(req.body, true);
  if (error) return fail(res, 400, error);
  if (task.auto && value.proof) delete value.proof; // a system task never asks for proof
  task.set({ ...value, updatedByName: req.user.name });
  await task.save();
  logActivity(req, { area: 'my-day', action: value.active === false ? 'Recurring task switched off' : 'Recurring task changed', text: task.text.slice(0, 150), refType: 'task', refId: task._id });
  res.json({ success: true });
});

module.exports = { getMyDay, getReport, tick, untick, tickFile, saveEod, createTodo, updateTodo, listTasks, createTask, updateTask, readTask };
