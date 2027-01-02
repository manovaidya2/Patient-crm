// Green and Red Flags (the blueprint's quality events), asked 2026-12-16.
//   Green Flag: good work with its reason (initiative, a safe catch, good service, an improvement). Given by the Admin,
//               the Manager or the Doctor; it counts at once. The proof is optional.
//   Red Flag:   a mistake. It counts against the person only after a check: raised -> the person may write their side
//               -> confirmed with proof (and what has to be fixed) or not confirmed -> the fix is done -> closed.
// A flag never changes any score by itself. Whoever caught another person's mistake can get a Green Flag for the safe
// catch in the same step: the mistake stays with the one who made it.
const mongoose = require('mongoose');
const User = require('../models/User');
const { asyncHandler } = require('../middleware/errorHandler');
const { ROLES, ROLE_LABELS, isAdminLike } = require('../constants/roles');
const { DailyFlag, DailyReport } = require('./models');
const { REPORTING_ROLES } = require('./metrics');
const { isDay, dayOf, addDays } = require('./time');
const { proofProblem, logOf } = require('./rules');
const { filesOf, MAX_FILES } = require('./upload');

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const clean = (value, max) => String(value ?? '').trim().slice(0, max);
const canFlag = (user) => isAdminLike(user) || user?.role === ROLES.DOCTOR;
const isMine = (flag, user) => String(flag.person) === String(user._id);
// Who can be flagged: the reporting teams, and the Manager (by the Admin or the Doctor). Never oneself.
const flaggable = (user) => [...REPORTING_ROLES, ...(user.role === ROLES.MANAGER ? [] : [ROLES.MANAGER])];
const changed = (req, ...ids) => ids.forEach((id) => req.app.get('io')?.emit('daily:changed', { user: String(id || ''), flag: true }));

const GREEN = { initiative: 'Initiative', safe_catch: 'Safe catch', good_service: 'Good service', improvement: 'Improvement' };
const BACK_DAYS = 60; // a flag is about something of the last two months
const COUNTS = ['confirmed', 'fixed', 'closed']; // a Red Flag in these states counts against the person

const view = (f, user) => ({
  id: String(f._id), kind: f.kind, state: f.state, counts: f.kind === 'green' ? f.state === 'given' : COUNTS.includes(f.state),
  person: String(f.person), personName: f.personName, personRole: ROLE_LABELS[f.personRole] || f.personRole,
  category: f.category, categoryLabel: GREEN[f.category] || '', title: f.title, details: f.details, who: f.who, day: f.day, proof: f.proof || [],
  source: f.source?.report ? { report: String(f.source.report), key: f.source.key, label: f.source.label } : null, linked: f.linked ? String(f.linked) : null,
  raisedByName: f.raisedByName, raisedByRole: ROLE_LABELS[f.raisedByRole] || f.raisedByRole, createdAt: f.createdAt,
  reply: f.reply?.at ? f.reply : null, decision: f.decision || null, fix: f.fix?.what ? f.fix : null, fixed: f.fixed || null, closed: f.closed || null, removed: f.removed || null, log: f.log || [],
  mine: isMine(f, user), canCheck: canFlag(user) && !isMine(f, user),
});

// @route GET /api/daily/flags?person=&day=   Admin / Manager / Doctor: every flag of the last 60 days (or of one person / day),
// with the people who can be flagged. Anyone else: their own.
const list = asyncHandler(async (req, res) => {
  const senior = canFlag(req.user);
  const filter = { day: { $gte: addDays(dayOf(), -BACK_DAYS) } };
  if (!senior) filter.person = req.user._id;
  else if (mongoose.isValidObjectId(req.query.person)) filter.person = req.query.person;
  if (isDay(req.query.day)) filter.day = req.query.day;
  const [rows, people] = await Promise.all([
    DailyFlag.find(filter).sort({ createdAt: -1 }).limit(500).lean(),
    senior ? User.find({ isActive: { $ne: false }, role: { $in: flaggable(req.user) }, _id: { $ne: req.user._id } }).select('name role').sort({ name: 1 }).lean() : [],
  ]);
  res.json({
    success: true, flags: rows.map((f) => view(f, req.user)), categories: GREEN,
    people: people.map((p) => ({ id: String(p._id), name: p.name, role: p.role, roleLabel: ROLE_LABELS[p.role] || p.role })),
  });
});

// The entry of a daily report a Red Flag is raised from: it must really be in that person's report.
const sourceOf = async (body, person) => {
  if (!body.report) return { value: null };
  const report = mongoose.isValidObjectId(body.report) ? await DailyReport.findById(body.report).lean() : null;
  if (!report || String(report.user) !== String(person._id)) return { error: 'This report was not found.' };
  const key = clean(body.key, 200);
  const entry = logOf(report).find((r) => r.id === key);
  if (!entry) return { error: 'This entry is not in the report any more.' };
  if (await DailyFlag.exists({ 'source.report': report._id, 'source.key': key, kind: 'red', state: { $ne: 'removed' } })) return { error: 'A Red Flag is already raised for this entry.', status: 409 };
  return { value: { report: report._id, key, label: [entry.what, entry.title].filter(Boolean).join(': ') }, day: report.day };
};

// @route POST /api/daily/flags   { kind, person, category, title, details, who, day, foundBy, report, key } + files `proof`
const give = asyncHandler(async (req, res) => {
  if (!canFlag(req.user)) return fail(res, 403, 'Only the Admin, the Manager or the Doctor gives flags.');
  const kind = req.body.kind === 'red' ? 'red' : req.body.kind === 'green' ? 'green' : '';
  if (!kind) return fail(res, 400, 'Choose a Green or a Red Flag.');
  const ids = [req.body.person, req.body.foundBy].filter(Boolean).map(String);
  if (ids.some((id) => !mongoose.isValidObjectId(id) || id === String(req.user._id))) return fail(res, 400, 'Choose who the flag is for. You cannot flag yourself.');
  const found = await User.find({ _id: { $in: ids }, isActive: { $ne: false }, role: { $in: flaggable(req.user) } }).select('name role').lean();
  const person = found.find((u) => String(u._id) === String(req.body.person));
  if (!person) return fail(res, 400, 'Choose who the flag is for.');
  const catcher = req.body.foundBy && kind === 'red' ? found.find((u) => String(u._id) === String(req.body.foundBy)) : null;
  if (req.body.foundBy && kind === 'red' && (!catcher || String(catcher._id) === String(person._id))) return fail(res, 400, 'Whoever caught the mistake must be someone else from the teams.');
  const title = clean(req.body.title, 200);
  if (title.length < 3) return fail(res, 400, kind === 'green' ? 'Write what was good.' : 'Write what went wrong.');
  const category = kind === 'green' ? String(req.body.category || '') : '';
  if (kind === 'green' && !GREEN[category]) return fail(res, 400, 'Choose what kind of good work it was.');
  const src = await sourceOf(req.body, person);
  if (src.error) return fail(res, src.status || 400, src.error);
  const day = src.day || (isDay(req.body.day) ? req.body.day : dayOf());
  if (day > dayOf() || day < addDays(dayOf(), -BACK_DAYS)) return fail(res, 400, `The day must be within the last ${BACK_DAYS} days.`);
  const proof = filesOf(req);
  if (proof.length > MAX_FILES) return fail(res, 400, `At most ${MAX_FILES} files can be added.`);
  const now = new Date();
  const base = { day, raisedBy: req.user._id, raisedByName: req.user.name, raisedByRole: req.user.role, who: clean(req.body.who, 120) };
  const made = await DailyFlag.create({
    ...base, kind, person: person._id, personName: person.name, personRole: person.role, category, title, details: clean(req.body.details, 2000), proof,
    source: src.value || undefined, state: kind === 'green' ? 'given' : 'checking',
    log: [{ at: now, byName: req.user.name, text: kind === 'green' ? `Green Flag given to ${person.name}` : `Red Flag raised for ${person.name}` }],
  });
  let bonus = null;
  if (catcher) {
    bonus = await DailyFlag.create({
      ...base, kind: 'green', person: catcher._id, personName: catcher.name, personRole: catcher.role, category: 'safe_catch', title: `Caught: ${title}`.slice(0, 200),
      details: `Caught a mistake of ${person.name}.`, state: 'given', linked: made._id, log: [{ at: now, byName: req.user.name, text: `Green Flag given to ${catcher.name} for catching the mistake` }],
    });
    made.linked = bonus._id; await made.save();
  }
  changed(req, person._id, catcher?._id);
  const message = kind === 'green' ? `Green Flag given to ${person.name}.` : `Red Flag raised for ${person.name}. It counts only once it is confirmed.${catcher ? ` ${catcher.name} got a Green Flag for catching it.` : ''}`;
  res.status(201).json({ success: true, message, flag: view(made, req.user), ...(bonus ? { bonus: view(bonus, req.user) } : {}) });
});

// @route POST /api/daily/flags/:id/:step   { note, fix, fixDue } + files `proof`
//   reply    the person: their side of a Red Flag, while it is being checked (can be changed until the decision)
//   confirm  Admin / Manager / Doctor: the mistake is real; needs the proof (a file or the details) and may say what to fix
//   reject   Admin / Manager / Doctor: not confirmed, with the reason; it never counts
//   fixed    the person: the fix is done
//   close    Admin / Manager / Doctor: checked, closed
//   remove   Admin / Manager / Doctor: a flag given by mistake (a Green Flag, or a Red Flag not decided yet), with the reason
const step = asyncHandler(async (req, res) => {
  const flag = mongoose.isValidObjectId(req.params.id) ? await DailyFlag.findById(req.params.id) : null;
  if (!flag || !(isMine(flag, req.user) || canFlag(req.user))) return fail(res, 404, 'This flag was not found.');
  const note = clean(req.body.note, 2000); const proof = filesOf(req); const now = new Date();
  const write = (text) => flag.log.push({ at: now, byName: req.user.name, text });
  const done = { at: now, byName: req.user.name, note, proof };
  const red = flag.kind === 'red';
  const { step: name } = req.params;
  let message;
  if (['reply', 'fixed'].includes(name)) {
    if (!isMine(flag, req.user)) return fail(res, 403, 'Only the person the flag is about can do this.');
    if (name === 'reply') {
      if (!red || flag.state !== 'checking') return fail(res, 409, 'A reply can be written only while the Red Flag is being checked.');
      if (note.length < 3) return fail(res, 400, 'Write your side in a few words.');
      flag.reply = { text: note, at: now }; write(`Replied: ${note}`); message = 'Your reply is saved. It is read before the decision.';
    } else {
      if (flag.state !== 'confirmed' || !flag.fix?.what) return fail(res, 409, 'There is no fix waiting on this flag.');
      const missing = proofProblem({ files: proof.length, note, what: flag.fix.what });
      if (missing) return fail(res, 400, missing);
      Object.assign(flag, { state: 'fixed', fixed: done }); write(`Fix done: ${note}`); message = `Fix saved. ${flag.raisedByName} will close it.`;
    }
  } else {
    if (!canFlag(req.user) || isMine(flag, req.user)) return fail(res, 403, 'Only the Admin, the Manager or the Doctor can do this, and not on their own flag.');
    if (name === 'confirm' || name === 'reject') {
      if (!red || flag.state !== 'checking') return fail(res, 409, 'This Red Flag is already decided.');
      if (name === 'reject') {
        if (note.length < 3) return fail(res, 400, 'Write why it is not confirmed.');
        Object.assign(flag, { state: 'not_confirmed', decision: done }); write(`Not confirmed: ${note}`); message = 'Not confirmed. It does not count against anyone.';
      } else {
        const missing = proofProblem({ files: proof.length, note, what: flag.title });
        if (missing) return fail(res, 400, missing.replace('of what you did', 'of what went wrong'));
        const what = clean(req.body.fix, 1000);
        const due = req.body.fixDue ? new Date(req.body.fixDue) : null;
        if (due && (Number.isNaN(due.getTime()) || due <= now)) return fail(res, 400, 'The date for the fix must be a time that has not passed yet.');
        Object.assign(flag, { state: what ? 'confirmed' : 'closed', decision: done, fix: { what, dueAt: what ? due : null }, ...(what ? {} : { closed: done }) });
        write(`Confirmed: ${note}${what ? `. To fix: ${what}` : ''}`);
        message = what ? `Confirmed. ${flag.personName} has to do the fix.` : 'Confirmed and closed.';
      }
    } else if (name === 'close') {
      if (!red || !['confirmed', 'fixed'].includes(flag.state)) return fail(res, 409, 'Only a confirmed Red Flag can be closed.');
      Object.assign(flag, { state: 'closed', closed: done }); write(`Closed${note ? `: ${note}` : ''}`); message = 'Red Flag closed.';
    } else if (name === 'remove') {
      if (!['given', 'checking'].includes(flag.state)) return fail(res, 409, 'A decided Red Flag cannot be removed. Close it instead.');
      if (note.length < 3) return fail(res, 400, 'Write why it is removed.');
      Object.assign(flag, { state: 'removed', removed: done }); write(`Removed: ${note}`); message = 'Flag removed. It is kept in the history.';
    } else return fail(res, 404, 'Unknown step.');
  }
  await flag.save();
  changed(req, flag.person);
  res.json({ success: true, message, flag: view(flag, req.user) });
});

// Green and confirmed Red Flags of each person in a period, for the overview.
const countsOf = async (fromDay, toDay) => {
  const rows = await DailyFlag.aggregate([
    { $match: { day: { $gte: fromDay, $lte: toDay }, $or: [{ kind: 'green', state: 'given' }, { kind: 'red', state: { $in: [...COUNTS, 'checking'] } }] } },
    { $group: { _id: '$person', green: { $sum: { $cond: [{ $eq: ['$kind', 'green'] }, 1, 0] } }, red: { $sum: { $cond: [{ $in: ['$state', COUNTS] }, { $cond: [{ $eq: ['$kind', 'red'] }, 1, 0] }, 0] } }, checking: { $sum: { $cond: [{ $eq: ['$state', 'checking'] }, 1, 0] } } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), { green: r.green, red: r.red, checking: r.checking }]));
};

module.exports = { list, give, step, countsOf, canFlag, GREEN, COUNTS };
