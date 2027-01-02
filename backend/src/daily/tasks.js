// Tasks given by the Admin, the Manager or the Doctor: what, to whom, by when; the person starts and finishes it, and
// the giver (or the Admin / Manager) checks it: verified, or sent back with the reason. Every step keeps its time.
// A task given by word of mouth is written down by the person themself, who names the giver: it then runs the same way.
const mongoose = require('mongoose');
const User = require('../models/User');
const { asyncHandler } = require('../middleware/errorHandler');
const { ROLES, ROLE_LABELS, isAdminLike } = require('../constants/roles');
const { DailyTask } = require('./models');
const { REPORTING_ROLES } = require('./metrics');
const { DAY_MS } = require('./time');
const { proofProblem, isProofText } = require('./rules');
const { filesOf } = require('./upload');

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const clean = (value, max) => String(value ?? '').trim().slice(0, max);
const canGive = (user) => isAdminLike(user) || user?.role === ROLES.DOCTOR;
const isMine = (task, user) => String(task.assignee) === String(user._id);
const isGiver = (task, user) => String(task.givenBy) === String(user._id);
// Who may check, change or cancel a task: whoever gave it, the Admin, and the Manager - but never the person doing it.
// A task the Admin or Doctor gave to the Manager is therefore not checked by the Manager.
const canCheck = (task, user) => !isMine(task, user) && (isGiver(task, user) || isAdminLike(user));
const givableRoles = (user) => [...REPORTING_ROLES, ...(user.role === ROLES.MANAGER ? [] : [ROLES.MANAGER])];
// Who gets tasks, and so may write one down for themself; and who they can name as its giver (never themself).
const takesTasks = (user) => [...REPORTING_ROLES, ROLES.MANAGER].includes(user?.role);
const giverRoles = (user) => (user?.role === ROLES.MANAGER ? [ROLES.ADMIN, ROLES.DOCTOR] : [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR]);
const giversFor = (user) => (takesTasks(user) ? User.find({ isActive: { $ne: false }, role: { $in: giverRoles(user) }, _id: { $ne: user._id } }).select('name role').sort({ name: 1 }).lean() : []);
const personOf = (p) => ({ id: String(p._id), name: p.name, role: p.role, roleLabel: ROLE_LABELS[p.role] || p.role });
const changed = (req, ...ids) => ids.forEach((id) => req.app.get('io')?.emit('daily:changed', { user: String(id || ''), task: true }));

const isOpen = (t) => ['open', 'started'].includes(t.status);
// A task the person added themself can be taken back by them while it is not done (a wrong entry).
const canRemoveOwn = (task, user) => Boolean(task.selfAdded) && isMine(task, user) && isOpen(task);
const view = (t, user, now = new Date()) => ({
  id: String(t._id), title: t.title, details: t.details, who: t.who, urgent: t.urgent, dueAt: t.dueAt, status: t.status, createdAt: t.createdAt,
  assignee: String(t.assignee), assigneeName: t.assigneeName, assigneeRole: ROLE_LABELS[t.assigneeRole] || t.assigneeRole, givenByName: t.givenByName, givenByRole: ROLE_LABELS[t.givenByRole] || t.givenByRole,
  startedAt: t.startedAt, doneAt: t.doneAt, doneNote: t.doneNote, proof: t.doneProof || [], proofText: isProofText(t.doneNote, t.title), late: t.late || (isOpen(t) && t.dueAt < now), overdue: isOpen(t) && t.dueAt < now,
  returns: t.returns || [], sentBack: isOpen(t) && (t.returns || []).some((r) => !r.redoneAt),
  verifiedAt: t.verifiedAt, verifiedByName: t.verifiedByName, verifyNote: t.verifyNote, cancelledAt: t.cancelledAt, cancelReason: t.cancelReason, log: t.log || [],
  canCheck: canCheck(t, user), mine: isMine(t, user), selfAdded: Boolean(t.selfAdded), canRemove: canRemoveOwn(t, user),
});
const ORDER = { open: 0, started: 0, done: 1, verified: 2, cancelled: 3 };
const byUrgency = (a, b) => ORDER[a.status] - ORDER[b.status] || (isOpen(a) ? new Date(a.dueAt) - new Date(b.dueAt) : new Date(b.doneAt || b.createdAt) - new Date(a.doneAt || a.createdAt));

// @route GET /api/daily/tasks/mine   My open tasks, and the ones finished in the last week.
const mine = asyncHandler(async (req, res) => {
  const since = new Date(Date.now() - 7 * DAY_MS);
  const [rows, givers] = await Promise.all([
    DailyTask.find({ assignee: req.user._id, $or: [{ status: { $in: ['open', 'started', 'done'] } }, { status: 'verified', verifiedAt: { $gte: since } }] }).limit(200).lean(),
    giversFor(req.user),
  ]);
  // `givers`: who the person can name when they write down a task themself (empty for whoever gets no tasks).
  res.json({ success: true, tasks: rows.map((t) => view(t, req.user)).sort(byUrgency), givers: givers.map(personOf) });
});

// @route GET /api/daily/tasks   All tasks (Admin / Manager) or the ones I gave (Doctor), with the people I can give to.
const list = asyncHandler(async (req, res) => {
  if (!canGive(req.user)) return fail(res, 403, 'Only the Admin, the Manager or the Doctor gives tasks.');
  const since = new Date(Date.now() - 30 * DAY_MS);
  const scope = isAdminLike(req.user) ? {} : { givenBy: req.user._id };
  const [rows, people] = await Promise.all([
    DailyTask.find({ ...scope, $or: [{ status: { $in: ['open', 'started', 'done'] } }, { updatedAt: { $gte: since } }] }).sort({ createdAt: -1 }).limit(400).lean(),
    User.find({ isActive: { $ne: false }, role: { $in: givableRoles(req.user) }, _id: { $ne: req.user._id } }).select('name role').sort({ name: 1 }).lean(),
  ]);
  res.json({ success: true, tasks: rows.map((t) => view(t, req.user)).sort(byUrgency), people: people.map(personOf) });
});

const readDue = (value) => { const due = new Date(value); return Number.isNaN(due.getTime()) ? null : due; };
// What a new task says, checked: { title, dueAt, ... } or { problem }.
const readTask = (body) => {
  const title = clean(body.title, 200); const dueAt = readDue(body.dueAt);
  if (title.length < 3) return { problem: 'Write what has to be done.' };
  if (!dueAt) return { problem: 'Give the date and time by when it has to be done.' };
  if (dueAt <= new Date()) return { problem: 'The deadline must be a time that has not passed yet.' };
  return { title, dueAt, details: clean(body.details, 2000), who: clean(body.who, 120), urgent: Boolean(body.urgent) };
};
// @route POST /api/daily/tasks/own   { title, details, who, urgent, dueAt, givenBy }
// A task the person was given by word of mouth: they write it down and name who gave it. The giver, the Admin and the
// Manager then see it with their other tasks and check it when it is done.
const addOwn = asyncHandler(async (req, res) => {
  if (!takesTasks(req.user)) return fail(res, 403, 'Only the teams that get tasks can add one for themselves.');
  const task = readTask(req.body);
  if (task.problem) return fail(res, 400, task.problem);
  const giver = mongoose.isValidObjectId(req.body.givenBy) && String(req.body.givenBy) !== String(req.user._id)
    ? await User.findOne({ _id: req.body.givenBy, isActive: { $ne: false }, role: { $in: giverRoles(req.user) } }).select('name role').lean() : null;
  if (!giver) return fail(res, 400, 'Choose who gave you this task.');
  const made = await DailyTask.create({
    ...task, selfAdded: true, assignee: req.user._id, assigneeName: req.user.name, assigneeRole: req.user.role, givenBy: giver._id, givenByName: giver.name, givenByRole: giver.role,
    log: [{ at: new Date(), byName: req.user.name, text: `Added by ${req.user.name} themself: given by ${giver.name}` }],
  });
  changed(req, req.user._id, giver._id);
  res.status(201).json({ success: true, message: `Task added. ${giver.name} and the Manager can see it.`, task: view(made, req.user) });
});

// @route POST /api/daily/tasks   { title, details, who, urgent, dueAt, assignees: [id] }   One task per person.
const give = asyncHandler(async (req, res) => {
  if (!canGive(req.user)) return fail(res, 403, 'Only the Admin, the Manager or the Doctor gives tasks.');
  const task = readTask(req.body);
  if (task.problem) return fail(res, 400, task.problem);
  const ids = [...new Set((Array.isArray(req.body.assignees) ? req.body.assignees : []).map(String))].filter((id) => mongoose.isValidObjectId(id) && id !== String(req.user._id)).slice(0, 50);
  const people = ids.length ? await User.find({ _id: { $in: ids }, isActive: { $ne: false }, role: { $in: givableRoles(req.user) } }).select('name role').lean() : [];
  if (!people.length || people.length !== ids.length) return fail(res, 400, 'Choose who has to do it.');
  const now = new Date();
  const made = await DailyTask.insertMany(people.map((p) => ({
    ...task,
    assignee: p._id, assigneeName: p.name, assigneeRole: p.role, givenBy: req.user._id, givenByName: req.user.name, givenByRole: req.user.role,
    log: [{ at: now, byName: req.user.name, text: `Given to ${p.name}` }],
  })));
  changed(req, ...people.map((p) => p._id));
  res.status(201).json({ success: true, message: made.length === 1 ? `Task given to ${people[0].name}.` : `Task given to ${made.length} people.`, tasks: made.map((t) => view(t, req.user)) });
});

// @route POST /api/daily/tasks/:id/:step   start | done | verify | return | cancel | due     { note, dueAt }
// 'done' needs a proof: files (`proof`), or the details of what was done in the note.
const step = asyncHandler(async (req, res) => {
  const task = mongoose.isValidObjectId(req.params.id) ? await DailyTask.findById(req.params.id) : null;
  if (!task || !(isMine(task, req.user) || isGiver(task, req.user) || isAdminLike(req.user))) return fail(res, 404, 'This task was not found.');
  const note = clean(req.body.note, 2000); const now = new Date();
  const write = (text) => task.log.push({ at: now, byName: req.user.name, text });
  let message;
  if (['start', 'done'].includes(req.params.step)) {
    if (!isMine(task, req.user)) return fail(res, 403, 'Only the person who has the task can do this.');
    if (!isOpen(task)) return fail(res, 409, 'This task is already finished.');
    if (req.params.step === 'start') {
      if (task.status === 'started') return fail(res, 409, 'This task is already started.');
      task.status = 'started'; task.startedAt = task.startedAt || now; write('Started'); message = 'Task started.';
    } else {
      const files = filesOf(req);
      const missing = proofProblem({ files: files.length, note, what: task.title });
      if (missing) return fail(res, 400, missing);
      const last = task.returns[task.returns.length - 1];
      Object.assign(task, { status: 'done', startedAt: task.startedAt || now, doneAt: now, doneNote: note, doneProof: files, late: task.late || now > task.dueAt });
      if (last && !last.redoneAt) { last.redoneAt = now; task.markModified('returns'); }
      write(`Done${note ? `: ${note}` : ''}${files.length ? ` (${files.length} ${files.length === 1 ? 'file' : 'files'} as proof)` : ''}`); message = `Done. ${task.givenByName} will check it.`;
    }
  } else if (req.params.step === 'cancel' && canRemoveOwn(task, req.user)) {
    // The person takes back a task they added themself, with the reason; it stays in the list as cancelled.
    if (note.length < 3) return fail(res, 400, 'Write why you are removing this task.');
    Object.assign(task, { status: 'cancelled', cancelledAt: now, cancelReason: note.slice(0, 500) }); write(`Removed by ${req.user.name}: ${note}`); message = 'Task removed.';
  } else {
    if (!canCheck(task, req.user)) return fail(res, 403, 'Only whoever gave the task, the Admin or the Manager can do this.');
    if (req.params.step === 'verify') {
      if (task.status !== 'done') return fail(res, 409, 'This task is not waiting for a check.');
      Object.assign(task, { status: 'verified', verifiedAt: now, verifiedByName: req.user.name, verifyNote: note.slice(0, 1000) }); write(`Verified${note ? `: ${note}` : ''}`); message = 'Task verified.';
    } else if (req.params.step === 'return') {
      if (task.status !== 'done') return fail(res, 409, 'Only a finished task can be sent back.');
      if (note.length < 3) return fail(res, 400, 'Write what has to be corrected.');
      const dueAt = req.body.dueAt ? readDue(req.body.dueAt) : null;
      if (req.body.dueAt && (!dueAt || dueAt <= now)) return fail(res, 400, 'The new deadline must be a time that has not passed yet.');
      task.status = 'open'; task.returns.push({ at: now, byName: req.user.name, note, doneAt: task.doneAt, doneNote: task.doneNote, doneProof: task.toObject().doneProof || [] }); if (dueAt) task.dueAt = dueAt;
      write(`Sent back: ${note}`); message = `Sent back to ${task.assigneeName}.`;
    } else if (req.params.step === 'due') {
      if (!isOpen(task)) return fail(res, 409, 'This task is already finished.');
      const dueAt = readDue(req.body.dueAt);
      if (!dueAt || dueAt <= now) return fail(res, 400, 'The new deadline must be a time that has not passed yet.');
      if (task.dueAt < now) task.late = true; // it had already passed: moving the date does not hide that
      task.dueAt = dueAt; write('Deadline changed'); message = 'Deadline changed.';
    } else if (req.params.step === 'cancel') {
      if (['verified', 'cancelled'].includes(task.status)) return fail(res, 409, 'This task is already closed.');
      Object.assign(task, { status: 'cancelled', cancelledAt: now, cancelReason: note.slice(0, 500) }); write(`Cancelled${note ? `: ${note}` : ''}`); message = 'Task cancelled.';
    } else return fail(res, 404, 'Unknown step.');
  }
  await task.save();
  changed(req, task.assignee, task.givenBy);
  res.json({ success: true, message, task: view(task, req.user) });
});

// The daily report is checked entry by entry, and a finished task is one of the entries: the same check then also counts
// for the task. Only tasks this person may check are touched; the others are left as they are.
const finished = async (user, ids, status) => (await DailyTask.find({ _id: { $in: ids.filter((id) => mongoose.isValidObjectId(id)) }, status: { $in: status } })).filter((t) => canCheck(t, user));
const verifyFromReport = async (req, ids) => {
  const now = new Date();
  for (const task of await finished(req.user, ids, ['done'])) {
    Object.assign(task, { status: 'verified', verifiedAt: now, verifiedByName: req.user.name, verifyNote: '' });
    task.log.push({ at: now, byName: req.user.name, text: 'Verified with the daily report' });
    // eslint-disable-next-line no-await-in-loop
    await task.save(); changed(req, task.assignee, task.givenBy);
  }
};
const returnFromReport = async (req, entries) => {
  const now = new Date(); const notes = new Map(entries.map((e) => [e.id, e.note]));
  for (const task of await finished(req.user, [...notes.keys()], ['done', 'verified'])) {
    const note = notes.get(String(task._id));
    task.returns.push({ at: now, byName: req.user.name, note, doneAt: task.doneAt, doneNote: task.doneNote, doneProof: task.toObject().doneProof || [] });
    Object.assign(task, { status: 'open', verifiedAt: null, verifiedByName: '', verifyNote: '' });
    task.log.push({ at: now, byName: req.user.name, text: `Sent back with the daily report: ${note}` });
    // eslint-disable-next-line no-await-in-loop
    await task.save(); changed(req, task.assignee, task.givenBy);
  }
};

// How many finished tasks wait for this person's check (the number on the Tasks tab).
const toCheckCount = (user) => DailyTask.countDocuments({ status: 'done', assignee: { $ne: user._id }, ...(isAdminLike(user) ? {} : { givenBy: user._id }) });

module.exports = { canGive, mine, list, give, addOwn, step, view, takesTasks, giverRoles, toCheckCount, verifyFromReport, returnFromReport };
