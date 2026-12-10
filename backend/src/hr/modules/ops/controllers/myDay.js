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

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const FREQ_NAMES = { d: 'Today', w: 'This week', m: 'This month' };
const isAdmin = (req) => isHrAdminLevel(req.hr.level);
const meAsMember = (req) => ({ id: String(req.user._id), name: req.user.name, role: req.user.role, level: S.levelOfRole(req.user.role) });

// What a tick shows beside the task.
const tagOf = (task, tick, connected) => {
  if (task.auto && connected) return tick ? 'Checked by system' : 'Checked by system';
  if (!tick) return PROOF_TYPES[task.proof]?.tag || '';
  return { auto: 'Proof saved', system: 'Checked by system', pending: 'Spot check pending', pass: 'Verified', fail: 'Failed check' }[tick.verdict] || '';
};
const tickView = (tick) => (tick ? {
  id: String(tick._id), verdict: tick.verdict, proofType: tick.proofType, proof: tick.proof, hasFile: Boolean(tick.file), fileName: tick.fileName,
  why: tick.why, at: tick.at, verifyNote: tick.verifyNote, verifiedByName: tick.verifiedByName, undone: tick.undone,
} : null);

// Ticks the system-checked tasks of today whose test is true (they are kept, so the history stays).
const settleAuto = async (member, tasks, ctx) => {
  const results = {};
  for (const task of tasks.filter((t) => t.auto && t.freq === 'd')) {
    const value = await S.autoCheckToday(task.auto, { userId: member.id, settings: ctx.settings, config: ctx.config, day: ctx.day, nowMin: ctx.nowMin, evidence: ctx.evidence });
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
      // A system task whose source is not connected yet is ticked by hand with a short note.
      proof: task.auto && !connected ? 'note' : task.auto ? 'system' : task.proof,
      proofName: PROOF_TYPES[task.auto && !connected ? 'note' : task.proof]?.name || '', prompt: PROOF_TYPES[task.auto && !connected ? 'note' : task.proof]?.prompt || '',
      done, tick: tickView(tick), tag: tagOf(task, tick, task.auto && connected),
    });
  }
  const count = (list) => ({ done: list.filter((t) => t.done).length, total: list.length });
  return { member, periods, tasks: groups, counts: { d: count(groups.d), w: count(groups.w), m: count(groups.m) } };
};

const context = async () => ({ settings: await loadSettings(), config: await S.loadConfig(), day: todayOf(), nowMin: R.minutesNow() });

// @route GET /api/hr/ops/my-day?user=<HR login id>   (another person's day: HR Admin / Super Admin only)
const getMyDay = asyncHandler(async (req, res) => {
  const ctx = await context();
  const logins = await S.hrLogins();
  let member = null;
  if (req.query.user && req.query.user !== String(req.user._id)) {
    if (!isAdmin(req)) return fail(res, 403, 'You can open only your own day');
    member = logins.find((l) => l.id === String(req.query.user)) || null;
    if (!member) return fail(res, 404, 'This person is not in the HR team');
  } else if (S.levelOfRole(req.user.role)) {
    member = meAsMember(req);
  }
  const day = member ? await dayOf(member, ctx) : null;
  const own = Boolean(member && member.id === String(req.user._id));

  // Delegated tasks: the HR Admin and the Super Admin see everyone's; the HR role its own.
  const todoFilter = isAdmin(req) ? {} : { assignee: req.user._id };
  const todos = await HrOpsTodo.find({ ...todoFilter, status: { $ne: 'cancelled' } }).sort({ status: 1, due: 1, createdAt: -1 }).limit(60).lean();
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
    tasks: day?.tasks || { d: [], w: [], m: [] }, counts: day?.counts || null, freqNames: FREQ_NAMES,
    todos: todos.map((t) => ({ id: String(t._id), text: t.text, assignee: String(t.assignee), assigneeName: t.assigneeName, due: t.due, priority: t.priority, status: t.status, overdue: t.status === 'open' && t.due && t.due < ctx.day, createdByName: t.createdByName })),
    eods: eods.map((e) => ({ id: String(e._id), userName: e.userName, day: e.day, done: e.done, blockers: e.blockers, tomorrow: e.tomorrow })),
    todayEod: todayEod ? { done: todayEod.done, blockers: todayEod.blockers, tomorrow: todayEod.tomorrow } : null,
    team, logins, proofTypes: PROOF_TYPES,
  });
});

// @route POST /api/hr/ops/my-day/ticks   { task, value } (+ file)   Tick one of my own tasks with its proof.
const tick = asyncHandler(async (req, res) => {
  const level = S.levelOfRole(req.user.role);
  if (!level) return fail(res, 403, 'Only the HR team has a checklist');
  if (!mongoose.isValidObjectId(req.body?.task)) return fail(res, 400, 'Choose the task');
  const task = await HrOpsTask.findOne({ _id: req.body.task, active: true }).lean();
  if (!task || task.forLevel !== level) return fail(res, 404, 'This task is not on your list');
  const ctx = await context();
  let proofType = task.proof;
  if (task.auto) {
    const evidence = await S.evidenceFor({ userId: String(req.user._id), from: ctx.day, to: ctx.day, settings: ctx.settings, config: ctx.config, now: ctx.day, nowMin: ctx.nowMin });
    const connected = (await S.autoCheckToday(task.auto, { userId: String(req.user._id), settings: ctx.settings, config: ctx.config, day: ctx.day, nowMin: ctx.nowMin, evidence })) !== null;
    if (connected) return fail(res, 400, 'This task ticks itself when the system sees the work done.');
    proofType = 'note';
  }
  const { value, error } = R.checkProof(proofType, req.body?.value, Boolean(req.file));
  if (error) return fail(res, 400, error);
  const period = R.periodKey(task.freq, ctx.day);
  const existing = await HrOpsTick.findOne({ task: task._id, user: req.user._id, period });
  if (existing && !existing.undone) return fail(res, 400, 'This task is already ticked');

  const recentTicks = await HrOpsTick.countDocuments({ user: req.user._id, verdict: { $ne: 'system' }, at: { $gte: new Date(Date.now() - R.BURST_SECONDS * 1000) } });
  const config = ctx.config;
  const why = R.spotCheckReason({ recentTicks, verifyPct: config.verifyPct });
  const fields = {
    taskText: task.text, userName: req.user.name, day: ctx.day, at: new Date(), proofType, proof: value,
    file: req.file ? storedPath('proofs', req.file) : '', fileName: req.file ? input.text(req.file.originalname, 120) : '',
    verdict: why ? 'pending' : 'auto', why, burst: why.startsWith('Several'), verifiedByName: '', verifiedBy: null, verifiedAt: null, verifyNote: '', undone: false,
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

// @route POST /api/hr/ops/my-day/eod   { done, blockers, tomorrow }   My end-of-day report (changed again the same day).
const saveEod = asyncHandler(async (req, res) => {
  if (!S.levelOfRole(req.user.role)) return fail(res, 403, 'Only the HR team sends end-of-day reports');
  const done = input.longText(req.body?.done, 2000);
  if (done.length < 10) return fail(res, 400, 'Write what you finished today (at least 10 characters)');
  const day = todayOf();
  const saved = await HrOpsEod.findOneAndUpdate(
    { user: req.user._id, day },
    { $set: { userName: req.user.name, done, blockers: input.longText(req.body?.blockers, 1000), tomorrow: input.longText(req.body?.tomorrow, 1000), at: new Date() } },
    { new: true, upsert: true, runValidators: true }
  ).lean();
  logActivity(req, { area: 'my-day', action: 'End-of-day report', text: `End-of-day report for ${day}`, refType: 'eod', refId: saved._id });
  res.json({ success: true, report: { done: saved.done, blockers: saved.blockers, tomorrow: saved.tomorrow } });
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

// @route PATCH /api/hr/ops/todos/:id   { status: open | done | cancelled }
const updateTodo = asyncHandler(async (req, res) => {
  const todo = mongoose.isValidObjectId(req.params.id) ? await HrOpsTodo.findById(req.params.id) : null;
  if (!todo) return fail(res, 404, 'Task not found');
  if (String(todo.assignee) !== String(req.user._id) && !isAdmin(req)) return fail(res, 403, 'This task belongs to someone else');
  const status = req.body?.status;
  if (!['open', 'done', 'cancelled'].includes(status)) return fail(res, 400, 'Choose the new status');
  if (status === 'cancelled' && !isAdmin(req) && String(todo.createdBy) !== String(req.user._id)) return fail(res, 403, 'Only the person who gave this task, the HR Admin or the Super Admin can cancel it');
  todo.status = status;
  todo.doneAt = status === 'done' ? new Date() : null;
  todo.updatedByName = req.user.name;
  await todo.save();
  logActivity(req, { area: 'my-day', action: status === 'done' ? 'Task done' : status === 'cancelled' ? 'Task cancelled' : 'Task reopened', text: todo.text.slice(0, 150), refType: 'todo', refId: todo._id });
  res.json({ success: true });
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
  const tasks = await HrOpsTask.find({}).sort({ forLevel: -1, order: 1, createdAt: 1 }).lean();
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

module.exports = { getMyDay, tick, untick, tickFile, saveEod, createTodo, updateTodo, listTasks, createTask, updateTask, readTask };
