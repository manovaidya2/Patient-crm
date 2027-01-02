// Care Schedule: the follow-ups, family sessions and development trackers of every phase whose medicine start date
// was filled after the explanation (utils/careSchedule.js, utils/careService.js). The PCC sets the call time, can
// reschedule it twice (then the session is on red alert until it is completed, marked missed by the parents or
// cancelled), records every call made (Call details), and fills the session's form (careTemplates/) to mark it done.
// The Manager / Admin reassigns a session to another person (e.g. the PCC is on leave that day).
const mongoose = require('mongoose');
const CareSession = require('../models/CareSession');
const User = require('../models/User');
const { asyncHandler } = require('../middleware/errorHandler');
const { ROLES } = require('../constants/roles');
const C = require('../utils/careSchedule');
const { leavesOf, leaveOn, syncCallReminder } = require('../utils/careService');
const { buildContext } = require('../utils/careContext');
const { phoneTail, DIRECTION_LABEL } = require('../utils/phoneCalls');
const R = require('../careTemplates/rules');
const { basicTemplate } = require('../careTemplates/basic');

const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode }); };
const text = (value, max = 500) => String(value ?? '').trim().slice(0, max);
const SEES_ALL = [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR];
const MANAGES = [ROLES.ADMIN, ROLES.MANAGER];
const seesAll = (user) => SEES_ALL.includes(user?.role);
const manages = (user) => MANAGES.includes(user?.role);
const mine = (user, s) => [s.assignee, s.owner].some((id) => id && String(id) === String(user._id));
// Every PCC reads any session (e.g. a colleague's patient's earlier follow-ups); acting is for its own people.
const mayView = (user, s) => seesAll(user) || mine(user, s) || user?.role === ROLES.ASSISTANT_DOCTOR;
const mayAct = (user, s) => seesAll(user) || mine(user, s);

// Nothing in the forms is required (asked 2026-11-21): the templates are served without their "required" marks.
const withoutRequired = (template) => ({ ...template, sections: (template.sections || []).map((section) => ({ ...section, blocks: (section.blocks || []).map(({ req, ...block }) => block) })) });
// The form of a session: the one its saved form was filled on, else the earlier plan's form for a session made on it,
// else the current one (careTemplates/index.js templateForSession).
const templateFor = (session) => {
  let own = null;
  try { own = require('../careTemplates').templateForSession(session); } catch (error) { own = null; }
  return withoutRequired(own || basicTemplate(session));
};

const MISSED_REASONS = ['Parent did not answer the calls', 'Parent busy / travelling', 'Parent refused the session', 'Child unwell / hospitalised', 'Wrong / switched-off number', 'Other'];
// "Close" on the session page: a follow-up / family session that will not happen (the parents do not pick up or reply,
// refused, ...). The first ones close it as missed by the patient, the rest as closed for that reason.
const CLOSE_REASONS = [
  { label: 'Missed by patient — no answer to calls', missed: true },
  { label: 'Missed by patient — no reply on WhatsApp / messages', missed: true },
  { label: 'Missed by patient — said they will call back, never did', missed: true },
  { label: 'Parent refused / not interested now', missed: true },
  { label: 'Parent busy / travelling', missed: true },
  { label: 'Child unwell / hospitalised', missed: false },
  { label: 'Wrong / switched-off number', missed: false },
  { label: 'Treatment stopped / patient inactive', missed: false },
  { label: 'Done another way (in clinic / other session)', missed: false },
  { label: 'Other', missed: false },
  // A foundation session that does not apply to the child (FCF-05 therapy not prescribed, FCF-04 with no nasya / oil):
  // closed, and the next foundation sessions take its day (careService.repackFoundation).
  { label: C.NOT_APPLICABLE, missed: false, kinds: ['foundation'] },
];
const closeReasonsFor = (session) => CLOSE_REASONS.filter((r) => !r.kinds || r.kinds.includes(session?.kind));
// Query follow-up (QF-01 ..., asked 2026-12-04, the earlier "short follow-up"): the PCC makes one by hand with what to
// confirm on a call. It has the call (call time, reschedule, call details) and the confirmation, no form.
// A Query Follow-up of a patient query writes its steps on that query (utils/queryTimeline).
const { noteOnQuery, qfWhen, solveQuery, canSolve, tellQuery } = require('../utils/queryTimeline');
const QUERY_TOPICS = { advice: 'Query / advice being followed', medicine: 'Stopped medicine started again', other: 'Other' };
const QUERY_RESULTS = {
  advice: { yes: 'Yes — being followed', partly: 'Partly', no: 'No — not being followed' },
  medicine: { yes: 'Yes — started again', partly: 'Not yet / irregular', no: 'No — not started' },
  other: { yes: 'Yes — confirmed', partly: 'Partly', no: 'No' },
};
const isQuery = (s) => s?.kind === 'query';
const ATTEMPT_LABEL = { not_connected: 'Not connected', busy: 'Busy — call later', switched_off: 'Switched off', wrong_number: 'Wrong number', callback: 'Asked to call back', connected: 'Picked up — talked' };
const durationText = (sec) => {
  if (sec == null) return '';
  const m = Math.floor(sec / 60); const s = sec % 60;
  return m ? `${m} min${s ? ` ${s} sec` : ''}` : `${s} sec`;
};

// One session for the lists and the patient page.
const viewOf = (s, { now = new Date(), leaves = new Map(), full = false } = {}) => {
  const state = C.stateOf(s, now);
  const day = C.dueDayOf(s);
  const leave = C.isOpen(s) ? leaveOn(leaves, s.assignee || s.owner, day) : null;
  return {
    id: String(s._id), patientId: String(s.patient), patientName: s.patientName, patientCode: s.patientCode, phase: s.phase,
    kind: s.kind, kindLabel: C.KIND_LABEL[s.kind], seq: s.seq, code: s.code, title: s.title, day: s.day, targetDate: s.targetDate,
    callAt: s.callAt, dueDay: day, status: s.status, state, stateLabel: C.STATE_LABEL[state] || state,
    owner: s.owner ? String(s.owner) : null, ownerName: s.ownerName || '', assignee: s.assignee ? String(s.assignee) : null, assigneeName: s.assigneeName || '',
    covered: Boolean(s.cover && String(s.assignee) !== String(s.owner)), cover: s.cover || null,
    // attempts: the calls that did not connect (as before); calls: every call recorded, talked: the ones that connected.
    reschedulesUsed: (s.reschedules || []).length, rescheduleLimit: C.RESCHEDULE_LIMIT, attempts: C.missedCalls(s).length,
    calls: (s.attempts || []).length, talked: (s.attempts || []).length - C.missedCalls(s).length,
    lastAttempt: C.missedCalls(s).slice(-1)[0] || null,
    leave: leave ? { ...leave, text: `${s.assigneeName || s.ownerName || 'The PCC'} is on leave ${leave.from === leave.to ? leave.from : `${leave.from} to ${leave.to}`}` } : null,
    final: s.form?.answers?.final || s.confirmation?.label || (s.status === 'completed' && (s.tracker?.files?.length || s.tracker?.filledLink) ? (C.isDoctorDay(s) ? 'Uploaded' : 'Tracker filled') : ''), hasDraft: Boolean(s.form?.savedAt) && s.status !== 'completed',
    tracker: s.tracker || null, query: s.query || null, confirmation: s.confirmation || null,
    whatsappSent: whatsappSent(s), whatsapp: s.whatsapp || null,
    completedAt: s.completedAt, completedByName: s.completedByName || '', missedReason: s.missedReason || '', missedAt: s.missedAt, missedByName: s.missedByName || '',
    cancelReason: s.cancelReason || '', cancelledAt: s.cancelledAt, cancelledByName: s.cancelledByName || '',
    closed: s.closed || null,
    reassignRequest: s.reassignRequest || null, reassignAsked: s.reassignRequest?.status === 'open',
    doctorRequests: (s.doctorRequests || []).map((d) => ({ advice: String(d.advice), level: d.level, at: d.at })),
    reminderDue: (s.reminders || []).some((r) => !r.doneAt && new Date(r.at) <= now),
    notesCount: (s.notes || []).length,
    ...(full ? { notes: s.notes || [], reminders: s.reminders || [], reschedules: s.reschedules || [], attemptsList: (s.attempts || []).map((a) => ({ ...a, label: ATTEMPT_LABEL[a.outcome] || a.outcome, connected: a.outcome === 'connected', calledAt: a.calledAt || a.at, duration: durationText(a.durationSec) })), log: s.log || [], form: s.form || null } : {}),
  };
};

const loadSession = async (req, { act = false } = {}) => {
  if (!mongoose.isValidObjectId(req.params.id)) fail('Session not found', 404);
  const session = await CareSession.findById(req.params.id);
  if (!session) fail('Session not found', 404);
  if (!(act ? mayAct : mayView)(req.user, session)) fail('This session is not yours', 403);
  return session;
};
const note = (session, user, line) => session.log.push({ at: new Date(), byName: user?.name || '', text: line });
const leavesFor = async (sessions) => {
  const open = sessions.filter(C.isOpen);
  if (!open.length) return new Map();
  const days = open.map(C.dueDayOf).filter(Boolean).sort();
  return leavesOf(open.map((s) => s.assignee || s.owner), days[0], days[days.length - 1]);
};
const tell = (req, session) => req.app?.get?.('io')?.emit?.('care:changed', { id: String(session._id), patientId: String(session.patient) });
const respond = async (req, res, session, extra = {}) => {
  await session.save();
  tell(req, session);
  const leaves = await leavesFor([session]);
  res.json({ success: true, session: viewOf(session.toObject(), { leaves, full: true }), ...extra });
};

// @route GET /api/care/sessions?view=work|today|overdue|alert|needs_time|upcoming|done|missed|cancelled|all&kind=&person=&q=
// The worklist. A PCC sees the sessions assigned to them; Admin, Manager and Doctor see everyone's (person= filters).
const WORK = ['alert', 'overdue', 'today', 'needs_time'];
const listSessions = asyncHandler(async (req, res) => {
  const now = new Date();
  const filter = {};
  if (!seesAll(req.user)) filter.assignee = req.user._id;
  else if (mongoose.isValidObjectId(req.query.person)) filter.assignee = req.query.person;
  if (C.KINDS.includes(req.query.kind)) filter.kind = req.query.kind;
  const view = String(req.query.view || 'work');
  if (['done', 'missed', 'cancelled'].includes(view)) filter.status = { done: 'completed', missed: 'missed', cancelled: 'cancelled' }[view];
  else if (view === 'closed') filter.status = { $in: ['missed', 'cancelled'] };
  else if (view !== 'all') filter.status = { $in: C.OPEN };
  const q = text(req.query.q, 80);
  if (q) filter.$or = [{ patientName: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }, { patientCode: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }];
  // Open work: everything due within the next 7 days or earlier (plus reminders due and reassign requests, whatever
  // the day); "upcoming" looks 60 days ahead.
  const horizon = C.addDays(C.dayOf(now), view === 'upcoming' ? 60 : ['all', 'requests'].includes(view) ? 400 : 7);
  if (filter.status?.$in) {
    const near = [{ targetDate: { $lte: horizon } }];
    if (view === 'work' || view === 'leave') near.push({ reminders: { $elemMatch: { doneAt: null, at: { $lte: now } } } }, { 'reassignRequest.status': 'open' });
    filter.$and = [{ $or: near }];
  }
  const rows = await CareSession.find(filter).select('-form.answers -log').sort({ targetDate: 1, _id: 1 }).limit(['done', 'missed', 'cancelled', 'closed', 'all'].includes(view) ? 300 : 1000).lean();
  const leaves = await leavesFor(rows);
  let list = rows.map((s) => viewOf(s, { now, leaves }));
  const counts = { work: 0, alert: 0, overdue: 0, today: 0, needs_time: 0, upcoming: 0, leave: 0, requests: 0 };
  list.forEach((s) => {
    if (counts[s.state] != null) counts[s.state] += 1;
    if (WORK.includes(s.state)) counts.work += 1;
    if (s.leave) counts.leave += 1;
    if (s.reassignAsked) counts.requests += 1;
  });
  if (view === 'work') list = list.filter((s) => WORK.includes(s.state) || s.leave || s.reminderDue || (manages(req.user) && s.reassignAsked));
  else if (view === 'requests') list = list.filter((s) => s.reassignAsked);
  else if (['alert', 'overdue', 'today', 'needs_time', 'upcoming'].includes(view)) list = list.filter((s) => s.state === view);
  else if (view === 'leave') list = list.filter((s) => s.leave);
  const rank = { alert: 0, overdue: 1, today: 2, needs_time: 3, upcoming: 4 };
  if (!['done', 'missed', 'cancelled', 'closed', 'all'].includes(view)) list.sort((a, b) => (rank[a.state] ?? 9) - (rank[b.state] ?? 9) || String(a.dueDay).localeCompare(String(b.dueDay)));
  else list.sort((a, b) => new Date(b.completedAt || b.missedAt || b.cancelledAt || 0) - new Date(a.completedAt || a.missedAt || a.cancelledAt || 0));
  const staff = seesAll(req.user) ? (await User.find({ role: ROLES.ASSISTANT_DOCTOR, isActive: { $ne: false } }).select('name').sort({ name: 1 }).lean()).map((u) => ({ id: String(u._id), name: u.name })) : [];
  res.json({ success: true, sessions: list, counts, staff, canManage: manages(req.user), seesAll: seesAll(req.user) });
});

// @route GET /api/care/patients/:patientId  - every session of the patient, phase by phase, with each phase's supplies.
const patientSessions = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.patientId)) fail('Patient not found', 404);
  const Patient = require('../models/Patient');
  const patient = await Patient.findById(req.params.patientId).select('assignedDoctor stages.number stages.carePlan stages.transit.explanationDoctor').lean();
  if (!patient) fail('Patient not found', 404);
  const rows = await CareSession.find({ patient: patient._id }).select('-form.answers -log').sort({ phase: 1, day: 1, _id: 1 }).lean();
  if (!seesAll(req.user) && req.user.role !== ROLES.ASSISTANT_DOCTOR && String(patient.assignedDoctor || '') !== String(req.user._id) && !rows.some((s) => mine(req.user, s))) fail('This patient is not yours', 403);
  const leaves = await leavesFor(rows);
  const now = new Date();
  const phases = (patient.stages || []).filter((s) => s.carePlan?.parts?.length || rows.some((r) => r.phase === s.number)).map((s) => ({
    phase: s.number,
    plan: s.carePlan ? { startedAt: s.carePlan.startedAt, startedByName: s.carePlan.startedByName, parts: s.carePlan.parts || [], coveredDays: C.coveredDays(s.carePlan.parts || []), phaseDays: s.carePlan.phaseDays || C.PHASE_DAYS } : null,
    sessions: rows.filter((r) => r.phase === s.number).map((r) => viewOf(r, { now, leaves })),
    canAddQuery: mayAddQuery(req.user, patient, s, rows.filter((r) => r.phase === s.number)),
  }));
  res.json({ success: true, phases, canManage: manages(req.user), queryTopics: QUERY_TOPICS });
});

// @route GET /api/care/sessions/:id  - the session with its form template, what the CRM fills in it and the
// parents' phone numbers (for the call).
const getSession = asyncHandler(async (req, res) => {
  const session = await loadSession(req);
  const Patient = require('../models/Patient');
  const template = templateFor(session);
  const [context, leaves, contact, linked] = await Promise.all([
    buildContext(session.toObject(), req.user, template), leavesFor([session]),
    Patient.findById(session.patient).select('patientName patientCode number alternateNumber guardianName relativeName age category').lean(),
    // The patient query this QF follows: it can be closed with the QF once its answer is with the patient.
    isQuery(session) && session.query?.advice ? require('../models/AdviceRequest').findById(session.query.advice).select('ref status sentToPatientAt resolvedAt').lean().catch(() => null) : null,
  ]);
  res.json({
    success: true, session: viewOf(session.toObject(), { leaves, full: true }), template, context,
    contact: contact ? { name: contact.patientName, code: contact.patientCode || '', phone: contact.number || '', alternate: contact.alternateNumber || '', parent: contact.guardianName || contact.relativeName || '', age: contact.age || '', category: contact.category || '' } : null,
    canAct: mayAct(req.user, session), canManage: manages(req.user), missedReasons: MISSED_REASONS, closeReasons: closeReasonsFor(session), attemptOutcomes: ATTEMPT_LABEL,
    queryTopics: QUERY_TOPICS, queryResults: isQuery(session) ? QUERY_RESULTS[session.query?.topic] || QUERY_RESULTS.other : null,
    linkedQuery: linked ? { id: String(linked._id), ref: linked.ref || '', solved: Boolean(linked.resolvedAt), canClose: canSolve(linked) } : null,
  });
});

// ---- Query follow-ups -----------------------------------------------------------------------------------------------
// Who makes one for a patient's phase: Admin, Manager, Doctor, and the patient's PCC (their PCC, the phase's explanation
// PCC, or the one the phase's sessions are given to).
const mayAddQuery = (user, patient, stage, sessions = []) => {
  if (seesAll(user)) return true;
  if (user?.role !== ROLES.ASSISTANT_DOCTOR) return false;
  const pccs = [patient?.assignedDoctor, stage?.transit?.explanationDoctor].filter(Boolean).map((x) => String(x._id || x));
  return pccs.includes(String(user._id)) || sessions.some((s) => mine(user, s));
};

// @route POST /api/care/patients/:patientId/query  { phase, topic, note, dueDate, callAt, fromSession }
// A query follow-up made by hand: what to confirm on the call (topic + note), the day (or the call time) and, when it
// comes from a session (e.g. the follow-up where the parents asked), that session. It is given to the PCC who makes it
// (else the patient's PCC).
const createQuery = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.patientId)) fail('Patient not found', 404);
  const Patient = require('../models/Patient');
  const patient = await Patient.findById(req.params.patientId).select('patientName patientCode assignedDoctor currentStage stages.number stages.carePlan stages.transit.explanationDoctor').lean();
  if (!patient) fail('Patient not found', 404);
  // Made from a patient query (Patient Queries page, user 2026-12-18): linked to it, in the query's phase.
  const advice = req.body?.advice ? (mongoose.isValidObjectId(req.body.advice) ? await require('../models/AdviceRequest').findOne({ _id: req.body.advice, patient: patient._id }).select('stage query resolvedAt').lean() : null) : null;
  if (req.body?.advice && !advice) fail('Query not found for this patient', 404);
  if (advice?.resolvedAt) fail('This query is already solved');
  const phase = Number(req.body?.phase) || Number(advice?.stage) || Number(patient.currentStage);
  const stage = (patient.stages || []).find((s) => s.number === phase);
  if (!stage) fail('Choose the phase');
  const sessions = await CareSession.find({ patient: patient._id, phase }).select('kind seq code owner ownerName assignee').lean();
  if (!mayAddQuery(req.user, patient, stage, sessions)) fail("Only this patient's PCC (or the Admin / Manager / Doctor) makes a query follow-up", 403);
  const topic = QUERY_TOPICS[req.body?.topic] ? req.body.topic : '';
  if (!topic) fail('Choose what to confirm');
  const said = text(req.body?.note, 1000);
  if (said.length < 3) fail('Write what to confirm on the call');
  const callAt = req.body?.callAt ? await callTime(req.body.callAt) : null;
  const day = callAt ? C.dayOf(callAt) : String(req.body?.dueDate || '');
  if (!C.validDay(day)) fail('Choose the day of the call');
  if (day < C.dayOf(new Date())) fail('The day cannot be in the past');
  if (C.isOffDay(day)) fail('The clinic is closed on Wednesday. Choose another day.');
  const from = mongoose.isValidObjectId(req.body?.fromSession) ? await CareSession.findOne({ _id: req.body.fromSession, patient: patient._id }).select('code').lean() : null;
  const seq = Math.max(0, ...sessions.filter(isQuery).map((s) => Number(s.seq) || 0)) + 1;
  const owned = sessions.find((s) => s.owner);
  const owner = owned ? { id: owned.owner, name: owned.ownerName } : await require('../utils/careService').ownerOf(patient, stage);
  const assignee = req.user.role === ROLES.ASSISTANT_DOCTOR || !owner.id ? { id: req.user._id, name: req.user.name } : owner;
  const start = (stage.carePlan?.parts || []).find((p) => Number(p.offsetDays || 0) === 0)?.startDate;
  const now = new Date();
  const session = new CareSession({
    patient: patient._id, patientName: patient.patientName, patientCode: patient.patientCode || '', phase,
    kind: 'query', seq, code: `QF-${String(seq).padStart(2, '0')}`, title: `${C.KIND_LABEL.query} ${String(seq).padStart(2, '0')}`,
    day: start ? Math.max(1, C.diffDays(day, start) + 1) : 0, supplyKey: '', targetDate: day, callAt, status: callAt ? 'scheduled' : 'pending',
    owner: owner.id || assignee.id, ownerName: owner.id ? owner.name : assignee.name, assignee: assignee.id, assigneeName: assignee.name,
    query: { topic, topicLabel: QUERY_TOPICS[topic], note: said, fromSession: from?._id || null, fromCode: from?.code || '', advice: advice?._id || null, at: now, byName: req.user.name },
    log: [{ at: now, byName: req.user.name, text: `Query follow-up made${from ? ` (from ${from.code})` : advice ? ' (from the patient query)' : ''} for ${day}: ${QUERY_TOPICS[topic]} — ${said}` }],
  });
  if (callAt) syncCallReminder(session, req.user.name);
  const changed = advice ? await noteOnQuery(advice._id, req.user, 'Query follow-up set', `${qfWhen(session)} — ${said}`) : null;
  res.status(201);
  await respond(req, res, session);
  tellQuery(req, changed);
});

// @route POST /api/care/sessions/:id/confirm  { result: yes | partly | no, note, solveQuery }  - what the parents said on
// the call: the query follow-up is done. The details are needed when it is not (fully) being done.
// solveQuery (a QF made from a patient query): the query is closed with it - when its answer is with the patient and no
// other QF of it is still to do. The answer says whether it was (`querySolved`).
const confirmQuery = asyncHandler(async (req, res) => {
  const session = await loadSession(req, { act: true });
  openOnly(session);
  if (!isQuery(session)) fail('Only a query follow-up is confirmed this way');
  const labels = QUERY_RESULTS[session.query?.topic] || QUERY_RESULTS.other;
  const result = labels[req.body?.result] ? req.body.result : '';
  if (!result) fail('Choose what the parents said (Yes / Partly / No)');
  const said = text(req.body?.note, 2000);
  if (result !== 'yes' && said.length < 3) fail('Write the details: what is not being done, and why');
  const now = new Date();
  session.confirmation = { result, label: labels[result], note: said, at: now, byName: req.user.name };
  Object.assign(session, { status: 'completed', completedAt: now, completedBy: req.user._id, completedByName: req.user.name });
  if (!session.callAt) session.callAt = now;
  note(session, req.user, `Confirmed: ${labels[result]}${said ? ` — ${said.slice(0, 200)}` : ''}`);
  const wantsClose = Boolean(session.query?.advice) && (req.body?.solveQuery === true || req.body?.solveQuery === 'true');
  const otherOpen = wantsClose ? await CareSession.exists({ _id: { $ne: session._id }, kind: 'query', 'query.advice': session.query.advice, status: { $in: C.OPEN } }) : null;
  let closed = false;
  const changed = await noteOnQuery(session.query?.advice, req.user, 'Query follow-up done', `${session.code}: ${labels[result]}${said ? ` — ${said}` : ''}`, wantsClose && !otherOpen ? (entry) => {
    if (!canSolve(entry)) return;
    solveQuery(entry, req.user, '', now, `After ${session.code}: ${labels[result]}`);
    closed = true;
  } : null);
  const querySolved = closed && Boolean(changed);
  if (querySolved) {
    note(session, req.user, 'The patient query is solved with this follow-up');
    await require('../models/Patient').updateOne({ _id: session.patient }, { $push: { activityLog: { action: `Patient query solved after ${session.code} (Phase ${changed.stage || '-'})`, details: labels[result], actorName: req.user.name, actorRole: req.user.role || '' } } })
      .catch((error) => console.error(`Patient activity not written: ${error.message}`));
  }
  await respond(req, res, session, wantsClose ? { querySolved } : {});
  tellQuery(req, changed);
});

const openOnly = (session) => { if (!C.isOpen(session)) fail(`This session is already ${session.status === 'completed' ? 'done' : session.status}`); };
// A development tracker has no call time and no form: the filled tracker is uploaded (completeUpload).
const NO_CALL_FOR_TRACKER = 'A development tracker has no call time or form: upload the filled tracker (with a note) to complete it';
const notTracker = (session) => { if (session.kind === 'tracker') fail(NO_CALL_FOR_TRACKER); };
// FCF-08 (the doctor's additional component) has calls but no form: it is completed by its upload (completeUpload).
// A query follow-up has calls and its confirmation (confirmQuery), no form.
const hasForm = (session) => {
  notTracker(session);
  if (C.isDoctorDay(session)) fail(`${session.code} has no form: call the parents, then upload (with a note) to complete it`);
  if (isQuery(session)) fail('A query follow-up has no form: record the call, then confirm it (Confirmation tab)');
};
// A call time: not in the past, not on a Wednesday.
const callTime = async (value) => {
  const problem = C.callTimeProblem(value, new Date());
  if (problem) fail(problem);
  return new Date(value);
};

// @route PATCH /api/care/sessions/:id/call  { callAt }  - the first call time (a set time moves only by rescheduling).
// It makes the call's reminder: 10 minutes before the call it pops up for the person the session is given to.
const setCallTime = asyncHandler(async (req, res) => {
  const session = await loadSession(req, { act: true });
  openOnly(session);
  notTracker(session);
  if (session.callAt) fail('The call time is already set. Use Reschedule to change it.');
  session.callAt = await callTime(req.body?.callAt);
  session.status = 'scheduled';
  syncCallReminder(session, req.user.name);
  note(session, req.user, `Call time set: ${C.istText(session.callAt)} (reminder 10 minutes before)`);
  if (truthy(req.body?.whatsappSent)) informed(session, req.user);
  await respond(req, res, session);
});

// The WhatsApp message to the parents with the session's date & time was sent (a tick of the PCC, for this call time).
const truthy = (value) => value === true || value === 'true';
const informed = (session, user, now = new Date()) => {
  session.whatsapp = { callAt: session.callAt, at: now, byName: user.name };
  note(session, user, `WhatsApp sent to the parents: ${C.KIND_LABEL[session.kind] || 'session'} on ${C.istText(session.callAt)}`);
};
const whatsappSent = (s) => Boolean(s?.callAt && s.whatsapp?.callAt && new Date(s.whatsapp.callAt).getTime() === new Date(s.callAt).getTime());

// @route POST /api/care/sessions/:id/whatsapp  - the PCC ticks it later (after setting the call time).
const markWhatsapp = asyncHandler(async (req, res) => {
  const session = await loadSession(req, { act: true });
  openOnly(session);
  if (!session.callAt) fail('Set the call time first: the message gives the date and time');
  if (whatsappSent(session)) fail('Already ticked for this call time', 409);
  informed(session, req.user);
  await respond(req, res, session);
});

// @route POST /api/care/sessions/:id/reschedule  { callAt, reason }  - at most twice; then complete, missed or cancel.
const reschedule = asyncHandler(async (req, res) => {
  const session = await loadSession(req, { act: true });
  openOnly(session);
  notTracker(session);
  if (!session.callAt) fail('Set the call time first');
  if (session.reschedules.length >= C.RESCHEDULE_LIMIT) fail(`This session was already rescheduled ${C.RESCHEDULE_LIMIT} times. Complete it, mark it missed by the parents, or cancel it.`);
  const reason = text(req.body?.reason, 500);
  if (!reason) fail('Write why the call is rescheduled');
  const to = await callTime(req.body?.callAt);
  session.reschedules.push({ at: new Date(), by: req.user._id, byName: req.user.name, from: session.callAt, to, reason });
  session.callAt = to;
  session.status = 'scheduled';
  syncCallReminder(session, req.user.name);
  note(session, req.user, `Rescheduled (${session.reschedules.length}/${C.RESCHEDULE_LIMIT}) to ${C.istText(to)}: ${reason} (reminder moved)`);
  if (truthy(req.body?.whatsappSent)) informed(session, req.user);
  await respond(req, res, session);
});

// @route POST /api/care/sessions/:id/attempt  { outcome, calledAt, minutes, note }  - Call details: a call made to the
// parents. When it was made (default now, not in the future); picked up ("connected": how many minutes, what was said)
// or not (why). Only the outcome is required.
const addAttempt = asyncHandler(async (req, res) => {
  const session = await loadSession(req, { act: true });
  openOnly(session);
  // Calls fetched from the staff phones: { phoneCallIds: [...], note }.
  const phoneCallIds = Array.isArray(req.body?.phoneCallIds) ? [...new Set(req.body.phoneCallIds.map(String))].slice(0, 10) : [];
  if (phoneCallIds.length) return addPhoneCalls(req, res, session, phoneCallIds);
  const outcome = String(req.body?.outcome || '');
  if (!ATTEMPT_LABEL[outcome]) fail('Choose whether the parent picked up, and if not, what happened');
  const now = new Date();
  const calledAt = req.body?.calledAt ? new Date(req.body.calledAt) : now;
  if (Number.isNaN(calledAt.getTime())) fail('Choose when the call was made');
  if (calledAt - now > 5 * 60000) fail('The call time cannot be in the future');
  const connected = outcome === 'connected';
  const raw = req.body?.minutes;
  let durationSec = null;
  if (connected && raw !== undefined && raw !== null && String(raw).trim() !== '') {
    const minutes = Number(raw);
    if (!Number.isFinite(minutes) || minutes < 0 || minutes > 600) fail('Duration: enter the minutes (0 to 600)');
    durationSec = Math.round(minutes * 60);
  }
  const said = text(req.body?.note, connected ? 3000 : 500);
  session.attempts.push({ at: now, by: req.user._id, byName: req.user.name, outcome, note: said, calledAt, durationSec });
  // The call was made: the call time's reminder stops (once it has started, or whenever the parent picked up).
  const callReminder = session.reminders.find((r) => r.kind === 'call' && !r.doneAt);
  if (callReminder && (connected || callReminder.at <= now)) Object.assign(callReminder, { doneAt: now, doneByName: `${req.user.name} (call recorded)` });
  const how = [ATTEMPT_LABEL[outcome], durationText(durationSec)].filter(Boolean).join(', ');
  note(session, req.user, `Call ${session.attempts.length} (${C.istText(calledAt)}): ${how}${said ? ` — ${said.slice(0, 200)}` : ''}`);
  await respond(req, res, session);
});

// ---- Calls from the staff phones (phoneCallController): instead of writing the call by hand, the calls made around
// the call time on any of this patient's numbers are fetched from the phones' call app, with their recordings.
const PHONE_WINDOW_MS = 10 * 60000;
const patientTails = async (patientId) => {
  const p = await require('../models/Patient').findById(patientId).select('number alternateNumber whatsappNumber').lean();
  return [...new Set([p?.number, p?.alternateNumber, p?.whatsappNumber].map(phoneTail).filter(Boolean))];
};
// This patient's calls: matched to the patient when they came in, or on one of the patient's numbers now.
const patientCallsQuery = (session, tails) => ({ $or: [{ patients: session.patient }, ...(tails.length ? [{ phoneTail: { $in: tails } }] : [])] });
const PHONE_FIELDS = 'startedAt direction durationSec userName phoneNumber matches recording.file recording.size';
const phoneCallView = (call, session, linked = new Set()) => {
  const match = (call.matches || []).find((m) => String(m.patient) === String(session.patient)) || (call.matches || [])[0] || {};
  return {
    id: String(call._id), startedAt: call.startedAt, direction: call.direction, directionLabel: DIRECTION_LABEL[call.direction] || 'Call',
    durationSec: call.durationSec || 0, duration: call.durationSec ? durationText(call.durationSec) : '', userName: call.userName || '',
    phoneNumber: call.phoneNumber || '', whose: match.label || '', recording: Boolean(call.recording?.file), size: call.recording?.size || 0,
    savedHere: linked.has(String(call._id)),
  };
};
const linkedCalls = (session) => new Set((session.attempts || []).filter((a) => a.phoneCall).map((a) => String(a.phoneCall)));

// A call is "around" a time when it was going on within 10 minutes of it: it started at most 10 minutes after, and
// ended (start + duration) at most 10 minutes before. The phone sends the call when it ends, with its start time, so a
// long talk still counts. LONGEST_CALL_MS only bounds the database look-up.
const LONGEST_CALL_MS = 6 * 3600000;
const callAround = (call, centers) => {
  const start = new Date(call.startedAt).getTime();
  const end = start + (Number(call.durationSec) || 0) * 1000;
  return centers.some((at) => start <= at + PHONE_WINDOW_MS && end >= at - PHONE_WINDOW_MS);
};
// The times to look around: ?around=<ISO>,<ISO>,... (the call time, the moment "Call" was pressed, now ...) or ?at=;
// none: the call time (or now).
const centersOf = (query, session) => {
  const raw = [...String(query?.around || '').split(','), query?.at].map((v) => String(v || '').trim()).filter(Boolean);
  const list = raw.map((v) => new Date(v).getTime()).filter((t) => Number.isFinite(t));
  if (raw.length && !list.length) fail('Choose the call time');
  if (!list.length) list.push((session.callAt ? new Date(session.callAt) : new Date()).getTime());
  return [...new Set(list)].slice(0, 6);
};

// @route GET /api/care/sessions/:id/phone-calls?around=<ISO>,<ISO>  (or ?at=<ISO>)  - this patient's calls going on
// within 10 minutes of those times (default: the call time).
const sessionPhoneCalls = asyncHandler(async (req, res) => {
  const session = await loadSession(req);
  const centers = centersOf(req.query, session);
  const PhoneCall = require('../models/PhoneCall');
  const tails = await patientTails(session.patient);
  const rows = await PhoneCall.find({
    ...patientCallsQuery(session, tails),
    startedAt: { $gte: new Date(Math.min(...centers) - PHONE_WINDOW_MS - LONGEST_CALL_MS), $lte: new Date(Math.max(...centers) + PHONE_WINDOW_MS) },
  }).select(PHONE_FIELDS).sort({ startedAt: 1 }).limit(200).lean();
  const linked = linkedCalls(session);
  res.json({
    success: true, at: new Date(centers[0]), around: centers.map((t) => new Date(t)), windowMinutes: PHONE_WINDOW_MS / 60000, numbers: tails.length,
    calls: rows.filter((row) => callAround(row, centers)).slice(-30).map((row) => phoneCallView(row, session, linked)),
  });
});

// @route GET /api/care/sessions/:id/phone-calls/:callId/recording  - a call's recording, only if it is this patient's.
const sessionCallRecording = asyncHandler(async (req, res) => {
  const session = await loadSession(req);
  if (!mongoose.isValidObjectId(req.params.callId)) fail('Call not found', 404);
  const tails = await patientTails(session.patient);
  const call = await require('../models/PhoneCall').findOne({ _id: req.params.callId, ...patientCallsQuery(session, tails) }).select('_id').lean();
  if (!call) fail('This call is not of this patient', 404);
  await require('./phoneCallController').sendRecording(req, res, call._id);
});

// The calls chosen from the phones become the session's call details: picked up (it lasted) or not, when, how long,
// who used the phone. The note goes with the call that was talked on (the longest), else with the latest one.
const addPhoneCalls = async (req, res, session, ids) => {
  if (ids.some((value) => !mongoose.isValidObjectId(value))) fail('Choose the calls again');
  const tails = await patientTails(session.patient);
  const calls = await require('../models/PhoneCall').find({ _id: { $in: ids }, ...patientCallsQuery(session, tails) }).select(PHONE_FIELDS).lean();
  if (calls.length !== ids.length) fail('A chosen call is not of this patient');
  const linked = linkedCalls(session);
  const fresh = calls.filter((call) => !linked.has(String(call._id))).sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt));
  if (!fresh.length) fail('These calls are already saved in this session');
  const talkedOn = (call) => call.durationSec > 0 && !['missed', 'rejected'].includes(call.direction);
  const said = text(req.body?.note, 3000);
  const noteOn = [...fresh].filter(talkedOn).sort((a, b) => b.durationSec - a.durationSec)[0] || fresh[fresh.length - 1];
  const now = new Date();
  for (const call of fresh) {
    const connected = talkedOn(call);
    session.attempts.push({
      at: now, by: req.user._id, byName: req.user.name, outcome: connected ? 'connected' : 'not_connected', note: call === noteOn ? said : '',
      calledAt: call.startedAt, durationSec: connected ? call.durationSec : null,
      phoneCall: call._id, phoneUser: call.userName || '', phoneDirection: call.direction || '', phoneRecording: Boolean(call.recording?.file),
    });
  }
  const anyConnected = fresh.some(talkedOn);
  const callReminder = session.reminders.find((r) => r.kind === 'call' && !r.doneAt);
  if (callReminder && (anyConnected || callReminder.at <= now)) Object.assign(callReminder, { doneAt: now, doneByName: `${req.user.name} (call recorded)` });
  const lines = fresh.map((call) => `${C.istText(call.startedAt)} ${DIRECTION_LABEL[call.direction] || 'Call'}${talkedOn(call) ? `, ${durationText(call.durationSec)}` : ', not picked up'}${call.userName ? ` (${call.userName}'s phone)` : ''}`);
  note(session, req.user, `Phone call${fresh.length > 1 ? 's' : ''} saved: ${lines.join('; ')}${said ? ` — ${said.slice(0, 200)}` : ''}`);
  await respond(req, res, session);
};

// @route POST /api/care/sessions/:id/missed  { reason, note }  - the parents missed it (any time, with the reason).
const markMissed = asyncHandler(async (req, res) => {
  const session = await loadSession(req, { act: true });
  openOnly(session);
  const picked = text(req.body?.reason, 200);
  if (!picked) fail('Choose why the parents missed it');
  const extra = text(req.body?.note, 500);
  if (picked === 'Other' && !extra) fail('Write the reason');
  Object.assign(session, { status: 'missed', missedAt: new Date(), missedReason: picked === 'Other' ? extra : [picked, extra].filter(Boolean).join(' — '), missedByName: req.user.name });
  note(session, req.user, `Missed by parents: ${session.missedReason}`);
  await respond(req, res, session);
});

// @route POST /api/care/sessions/:id/close  { reason, details }  - close a session that will not happen, with the reason
// and the details (both required). "Missed by patient" reasons close it as missed, the others as closed (cancelled).
const closeSession = asyncHandler(async (req, res) => {
  const session = await loadSession(req, { act: true });
  openOnly(session);
  const picked = closeReasonsFor(session).find((r) => r.label === String(req.body?.reason || ''));
  if (!picked) fail('Choose why it is closed');
  const details = text(req.body?.details, 1000);
  if (details.length < 3) fail('Write the details: what happened (calls made, messages sent, what the parent said)');
  const now = new Date();
  const line = `${picked.label} — ${details}`;
  const notConnected = C.missedCalls(session).length;
  session.closed = { reason: picked.label, details, missed: picked.missed, at: now, byName: req.user.name, attempts: notConnected };
  if (picked.missed) Object.assign(session, { status: 'missed', missedAt: now, missedReason: line, missedByName: req.user.name });
  else Object.assign(session, { status: 'cancelled', cancelledAt: now, cancelReason: line, cancelledByName: req.user.name });
  note(session, req.user, `Closed: ${line} (${notConnected} call${notConnected === 1 ? '' : 's'} not connected)`);
  const changed = isQuery(session) ? await noteOnQuery(session.query?.advice, req.user, 'Query follow-up closed', `${session.code}: ${line}`) : null;
  if (!C.notApplicable(session)) { await respond(req, res, session); tellQuery(req, changed); return undefined; }
  await session.save();
  const moved = await require('../utils/careService').repackFoundation({ session, user: req.user });
  return respond(req, res, session, { moved });
});

// @route POST /api/care/sessions/:id/cancel  { reason }
const cancelSession = asyncHandler(async (req, res) => {
  const session = await loadSession(req, { act: true });
  openOnly(session);
  const reason = text(req.body?.reason, 500);
  if (!reason) fail('Write why the session is cancelled');
  Object.assign(session, { status: 'cancelled', cancelledAt: new Date(), cancelReason: reason, cancelledByName: req.user.name });
  note(session, req.user, `Cancelled: ${reason}`);
  await respond(req, res, session);
});

// @route POST /api/care/sessions/:id/reopen  { reason }  - Admin / Manager: a session closed by mistake opens again.
const reopenSession = asyncHandler(async (req, res) => {
  if (!manages(req.user)) fail('Only the Admin or Manager reopens a session', 403);
  const session = await loadSession(req);
  if (C.isOpen(session)) fail('This session is open');
  const reason = text(req.body?.reason, 500);
  if (!reason) fail('Write why it is reopened');
  const was = session.status;
  Object.assign(session, { status: session.callAt ? 'scheduled' : 'pending', completedAt: null, completedBy: null, completedByName: '', missedAt: null, missedReason: '', missedByName: '', cancelledAt: null, cancelReason: '', cancelledByName: '', closed: undefined });
  note(session, req.user, `Reopened (was ${was}): ${reason}`);
  await respond(req, res, session);
});

// @route GET /api/care/staff?day=YYYY-MM-DD  - who a session can be given to: the PCCs only, with their leave that day.
const STAFF_ROLES = [ROLES.ASSISTANT_DOCTOR];
const listStaff = asyncHandler(async (req, res) => {
  const users = await User.find({ role: { $in: STAFF_ROLES }, isActive: { $ne: false } }).select('name role').sort({ name: 1 }).lean();
  const day = C.validDay(req.query.day) ? req.query.day : C.dayOf(new Date());
  const leaves = await leavesOf(users.map((u) => u._id), day, day);
  const order = (role) => STAFF_ROLES.indexOf(role);
  res.json({
    success: true,
    staff: users.sort((a, b) => order(a.role) - order(b.role) || a.name.localeCompare(b.name)).map((u) => ({ id: String(u._id), name: u.name, role: u.role, onLeave: Boolean(leaveOn(leaves, u._id, day)) })),
  });
});

// @route POST /api/care/sessions/:id/assign  { userId, reason }  - Admin / Manager give one session to another person
// (the case owner stays the PCC). Giving it back to the owner ends the cover.
const assignSession = asyncHandler(async (req, res) => {
  if (!manages(req.user)) fail('Only the Admin or Manager assigns sessions', 403);
  const session = await loadSession(req);
  openOnly(session);
  if (!mongoose.isValidObjectId(req.body?.userId)) fail('Choose who does this session');
  const to = await User.findById(req.body.userId).select('name role isActive').lean();
  if (!to || to.isActive === false) fail('That person was not found');
  if (!STAFF_ROLES.includes(to.role)) fail('A session is given to a PCC only');
  if (String(session.assignee) === String(to._id)) fail(`${to.name} already has this session`);
  const back = String(to._id) === String(session.owner);
  const reason = text(req.body?.reason, 300);
  if (!back && !reason) fail('Write why (e.g. the PCC is on leave that day)');
  const fromName = session.assigneeName || session.ownerName || '';
  session.assignee = to._id;
  session.assigneeName = to.name;
  session.cover = back ? undefined : { at: new Date(), by: req.user._id, byName: req.user.name, reason, fromName };
  if (session.reassignRequest?.status === 'open') Object.assign(session.reassignRequest, { status: 'done', decidedAt: new Date(), decidedByName: req.user.name, note: `Assigned to ${to.name}` });
  note(session, req.user, back ? `Given back to ${to.name} (the patient's PCC)` : `Assigned to ${to.name} (was ${fromName || 'nobody'}): ${reason}`);
  await respond(req, res, session);
});

// @route POST /api/care/sessions/:id/reassign-request  { reason, suggestedUserId }  - the PCC asks the Manager / Admin
// to give this session to someone else.
const requestReassign = asyncHandler(async (req, res) => {
  const session = await loadSession(req, { act: true });
  openOnly(session);
  if (session.reassignRequest?.status === 'open') fail('A session reassign request is already waiting for the Manager');
  const reason = text(req.body?.reason, 500);
  if (!reason) fail('Write why it should go to someone else');
  // The PCC only asks, with why; the Manager / Admin chooses who gets it (user, 2026-12-18). A person sent is ignored;
  // the "suggested" of older requests stays in their history.
  session.reassignRequest = { at: new Date(), by: req.user._id, byName: req.user.name, reason, suggested: null, suggestedName: '', status: 'open' };
  note(session, req.user, `Session reassign request: ${reason}`);
  await respond(req, res, session);
});
// @route POST /api/care/sessions/:id/reassign-request/decline  { note }  - Admin / Manager.
const declineReassign = asyncHandler(async (req, res) => {
  if (!manages(req.user)) fail('Only the Admin or Manager answers a session reassign request', 403);
  const session = await loadSession(req);
  if (session.reassignRequest?.status !== 'open') fail('No session reassign request is waiting');
  const reply = text(req.body?.note, 500);
  if (!reply) fail('Write why it stays with the same person');
  Object.assign(session.reassignRequest, { status: 'declined', decidedAt: new Date(), decidedByName: req.user.name, note: reply });
  session.markModified('reassignRequest');
  note(session, req.user, `Session reassign request declined: ${reply}`);
  await respond(req, res, session);
});

// Emergency / Urgent Doctor Review answers go to the doctor as an advice request (once per triage block and level).
const escalate = async (req, session, template, answers) => {
  const AdviceRequest = require('../models/AdviceRequest');
  const made = [];
  for (const item of R.escalationsOf(template, answers)) {
    if (session.doctorRequests.some((d) => d.blockId === item.blockId && d.level === item.level)) continue;
    const now = new Date();
    const query = `${session.code} ${session.title} (day ${session.day}) — ${item.level}${item.section ? ` | ${item.section}` : ''}${item.text ? `\n${item.text}` : ''}`;
    const advice = await AdviceRequest.create({
      patient: session.patient, stage: session.phase, query: query.slice(0, 3000), askedAt: now, isUrgent: item.level === 'Emergency',
      requestedBy: req.user._id, requestedByName: req.user.name, requestedByRole: req.user.role,
      timeline: [{ at: now, action: item.level === 'Emergency' ? 'Query raised (emergency) from the follow-up form' : 'Query raised from the follow-up form', details: query.slice(0, 1000), byName: req.user.name, byRole: req.user.role }],
    });
    session.doctorRequests.push({ advice: advice._id, level: item.level, blockId: item.blockId, at: now });
    note(session, req.user, `${item.level}: sent to the doctor (advice request)`);
    made.push(item.level);
    const server = req.app?.get?.('io');
    if (server) { server.to('advice:doctors').emit('advice:changed', { id: String(advice._id) }); ['enquiry:admins', 'enquiry:managers'].forEach((room) => server.to(room).emit('advice:changed', { id: String(advice._id) })); }
  }
  return made;
};

const writeForm = (session, template, body, user) => {
  const answers = R.cleanAnswers(body?.answers);
  const startedAt = body?.startedAt && !Number.isNaN(new Date(body.startedAt).getTime()) ? new Date(body.startedAt) : null;
  const form = session.form?.toObject?.() || session.form || {};
  const first = form.startedAt || startedAt || new Date();
  session.form = {
    templateKey: template.key, version: template.version || 1, answers, startedAt: first, savedAt: new Date(), savedByName: user.name,
    durationSec: Math.max(0, Math.round((Date.now() - new Date(first).getTime()) / 1000)),
  };
  session.markModified('form');
  return answers;
};

// @route PUT /api/care/sessions/:id/form  { answers, startedAt }  - save the form as a draft.
const saveForm = asyncHandler(async (req, res) => {
  const session = await loadSession(req, { act: true });
  openOnly(session);
  hasForm(session);
  const template = templateFor(session);
  const answers = writeForm(session, template, req.body, req.user);
  const sent = await escalate(req, session, template, answers);
  await respond(req, res, session, { sentToDoctor: sent });
});

// @route POST /api/care/sessions/:id/complete  { answers, startedAt }  - saves the form as filled and marks it done
// (no answer is required).
const completeSession = asyncHandler(async (req, res) => {
  const session = await loadSession(req, { act: true });
  openOnly(session);
  hasForm(session);
  const template = templateFor(session);
  const answers = writeForm(session, template, req.body, req.user);
  const sent = await escalate(req, session, template, answers);
  Object.assign(session, { status: 'completed', completedAt: new Date(), completedBy: req.user._id, completedByName: req.user.name });
  if (!session.callAt) session.callAt = new Date();
  note(session, req.user, `Done — ${answers.final || 'form filled'}`);
  await respond(req, res, session, { sentToDoctor: sent });
});

// ---- Files to the Records Room --------------------------------------------------------------------------------------
// Uploaded files (photos from the camera / scans / PDFs, saved by uploadRecordRoomImages) go at the end of the patient's
// Records Room PDF: their newest Records Room entry, or one made for the patient when they have none yet. Each file is
// named "<label> <n>". Returns the Records Room entry; on a failure the files are removed and nothing is added.
const removeUploads = (files) => Promise.all(files.map((file) => require('fs').promises.unlink(file.path).catch(() => {})));
const onlyImagesOrPdf = async (files) => {
  if (files.some((file) => !String(file.mimetype).startsWith('image/') && file.mimetype !== 'application/pdf')) { await removeUploads(files); fail('Only photos / images or PDF files'); }
};
const addToRecordRoom = async ({ session, files, label, user, now }) => {
  const Patient = require('../models/Patient');
  const RecordRoom = require('../models/RecordRoom');
  const { recordRoomConditions, looseSource } = require('../utils/recordRoomMatch');
  const { rebuildPdf } = require('./recordRoomController');
  const patient = await Patient.findById(session.patient).select('patientName patientCode').lean();
  const code = String(patient?.patientCode || session.patientCode || '').trim();
  const source = looseSource(code);
  const entries = source ? await require('../models/AppointmentManagementEntry').find({ [`values.${require('../utils/receptionFlow').RECEPTION_IDS.patientId}`]: { $regex: source, $options: 'i' } }).select('appointmentCode').lean() : [];
  const records = await RecordRoom.find({ $or: recordRoomConditions({ patientRef: session.patient, patientCode: code, appointmentCodes: entries.map((e) => e.appointmentCode) }) });
  const rank = (r) => new Date(r.pdfUpdatedAt || r.updatedAt || 0).getTime() + (r.treatmentStatus === 'bought' ? 1e13 : 0);
  let record = records.sort((a, b) => rank(b) - rank(a))[0];
  if (!record) record = new RecordRoom({ patient: session.patient, patientId: code, patientName: patient?.patientName || session.patientName, treatmentStatus: 'bought', firstReceivedAt: now, createdByName: user.name });
  const first = record.documents.length;
  try {
    record.documents.push(...files.map((file, i) => ({ url: `/uploads/records/${file.filename}`, fileName: `${label}${files.length > 1 ? ` ${i + 1}` : ''}${require('path').extname(file.filename)}`, uploadedAt: now, uploadedByName: user.name })));
    await rebuildPdf(record);
    await record.save();
  } catch (error) {
    record.documents.splice(first);
    await removeUploads(files);
    throw error;
  }
  return record;
};
const recordRoomOf = (record) => ({ id: String(record._id), pdfUrl: record.pdfUrl, pdfName: record.pdfName, pages: record.pdfPageCount });

// ---- Handwritten notes ----------------------------------------------------------------------------------------------
// @route POST /api/care/sessions/:id/notes  (multipart "files": photos from the camera / scans / PDFs)
// Each file is kept on the session and added at the end of the patient's Records Room PDF.
const uploadNotes = asyncHandler(async (req, res) => {
  const files = req.files || [];
  let session;
  try { session = await loadSession(req, { act: true }); } catch (error) { await removeUploads(files); throw error; }
  if (!files.length) fail('Take a photo or choose the note to upload');
  await onlyImagesOrPdf(files);
  const now = new Date();
  const label = `Handwritten note - ${session.code} ${session.title} (${C.dayOf(now)})`;
  const record = await addToRecordRoom({ session, files, label, user: req.user, now });
  files.forEach((file, i) => session.notes.push({ url: `/uploads/records/${file.filename}`, fileName: file.originalname || `${label} ${i + 1}`, mimeType: file.mimetype, at: now, byName: req.user.name, recordRoom: record._id, recordRoomPdf: record.pdfUrl, pdfPageCount: record.pdfPageCount }));
  note(session, req.user, `Handwritten note${files.length > 1 ? `s (${files.length})` : ''} uploaded and added to the Records Room PDF (${record.pdfPageCount} pages)`);
  await respond(req, res, session, { recordRoom: recordRoomOf(record) });
});

// ---- Development tracker --------------------------------------------------------------------------------------------
// A development tracker (DT-01, DT-02) has no call time and no form. Done = the filled tracker uploaded (one or more
// photos from the camera, scans or PDFs) with a note; the files also go at the end of the patient's Records Room PDF.
// (Asked 2026-11-30: this replaced the earlier "tracker sent" time + link of the filled tracker.)
// FCF-08 (the doctor's additional component, asked 2026-12-04) is done the same way, after its calls: the upload with a
// note completes it. Both keep the upload in `session.tracker`.
const uploadCompletes = (session) => session.kind === 'tracker' || C.isDoctorDay(session);
const uploadOnly = (session) => { if (!uploadCompletes(session)) fail('Only a development tracker or FCF-08 is completed this way'); };
const plainOf = (value) => (value?.toObject ? value.toObject() : value || {});
// @route POST /api/care/sessions/:id/upload-complete (and /tracker)  (multipart "files" + "note")  - completes it.
const completeUpload = asyncHandler(async (req, res) => {
  const files = req.files || [];
  let session;
  try {
    session = await loadSession(req, { act: true });
    uploadOnly(session);
    openOnly(session);
  } catch (error) { await removeUploads(files); throw error; }
  const doctorDay = C.isDoctorDay(session);
  if (!files.length) fail(doctorDay ? 'Upload the photos / files of this session to complete it' : 'Upload the filled tracker: take its photos or choose the file');
  await onlyImagesOrPdf(files);
  const said = text(req.body?.note, 3000);
  const now = new Date();
  const label = `${doctorDay ? 'Doctor-recommended component' : 'Development tracker'} - ${session.code} ${session.title} (${C.dayOf(now)})`;
  const record = await addToRecordRoom({ session, files, label, user: req.user, now });
  session.tracker = {
    ...plainOf(session.tracker), note: said,
    files: files.map((file, i) => ({ url: `/uploads/records/${file.filename}`, fileName: file.originalname || `${session.code} ${doctorDay ? 'upload' : 'tracker'} ${i + 1}`, mimeType: file.mimetype })),
    recordRoom: record._id, recordRoomPdf: record.pdfUrl, pdfPageCount: record.pdfPageCount, filledAt: now, filledByName: req.user.name,
  };
  Object.assign(session, { status: 'completed', completedAt: now, completedBy: req.user._id, completedByName: req.user.name });
  if (doctorDay && !session.callAt) session.callAt = now;
  note(session, req.user, `${doctorDay ? 'Uploaded' : 'Tracker uploaded'} (${files.length} file${files.length === 1 ? '' : 's'}, added to the Records Room PDF) — done${said ? `: ${said.slice(0, 200)}` : ''}`);
  await respond(req, res, session, { recordRoom: recordRoomOf(record) });
});

// ---- Reminders ------------------------------------------------------------------------------------------------------
// @route POST /api/care/sessions/:id/reminders  { at, note }
const addReminder = asyncHandler(async (req, res) => {
  const session = await loadSession(req, { act: true });
  openOnly(session);
  const at = new Date(req.body?.at);
  if (!req.body?.at || Number.isNaN(at.getTime())) fail('Choose when to be reminded');
  if (at.getTime() > Date.now() + 200 * 86400000) fail('The reminder is too far ahead');
  const noteText = text(req.body?.note, 300);
  if (!noteText) fail('Write what the reminder is for');
  session.reminders.push({ at, note: noteText, byName: req.user.name, createdAt: new Date() });
  note(session, req.user, `Reminder set for ${at.toISOString()}: ${noteText}`);
  await respond(req, res, session);
});
// @route PATCH /api/care/sessions/:id/reminders/:reminderId  { done: true | false }
const updateReminder = asyncHandler(async (req, res) => {
  const session = await loadSession(req, { act: true });
  const reminder = session.reminders.id(req.params.reminderId);
  if (!reminder) fail('Reminder not found', 404);
  const done = req.body?.done !== false;
  Object.assign(reminder, done ? { doneAt: new Date(), doneByName: req.user.name } : { doneAt: null, doneByName: '' });
  note(session, req.user, `Reminder ${done ? 'done' : 'opened again'}: ${reminder.note}`);
  await respond(req, res, session);
});

// ---- Doctor advice --------------------------------------------------------------------------------------------------
// @route GET /api/care/sessions/:id/advice  - the patient's queries to the doctor (newest first), those from this session
// marked. Each query is the whole one, as on Patient Queries (user, 2026-12-18): its Query ID, the thread, the doctor's
// answer (written and / or voice), its Query Follow-ups, and what the PCC can do next on the same query (send it, follow
// up, ask the doctor again ...) - so asking more about an answer does not need a new query.
const sessionAdvice = asyncHandler(async (req, res) => {
  const session = await loadSession(req);
  const AdviceRequest = require('../models/AdviceRequest');
  const advice = require('./adviceController');
  await require('../utils/queryRef').ensureQueryRefs();
  const rows = await AdviceRequest.find({ patient: session.patient }).populate('patient', advice.ADVICE_PATIENT_SELECT).sort({ createdAt: -1 }).limit(50).lean();
  const mineIds = new Set((session.doctorRequests || []).map((d) => String(d.advice)));
  const full = await advice.withFollowUps(rows, req.user);
  res.json({
    success: true,
    queries: full.map((q) => ({ ...q, fromThisSession: mineIds.has(String(q.id)) })),
    advice: rows.map((a) => ({
      id: String(a._id), phase: a.stage, query: a.query, askedAt: a.askedAt || a.createdAt, urgent: Boolean(a.isUrgent), by: a.requestedByName || '',
      status: a.resolvedAt ? 'solved' : a.status === 'advice_given' ? (a.sentToPatientAt ? 'sent to patient' : 'answered') : 'waiting for the doctor',
      advice: a.advice || '', adviceAt: a.adviceGivenAt, adviceBy: a.adviceGivenByName || '', voice: a.adviceVoice?.url || '', voiceSeconds: a.adviceVoice?.durationSec ?? null, fromThisSession: mineIds.has(String(a._id)), rounds: (a.rounds || []).length,
      // Still with the doctor: the PCC can ring the doctor's alarm (POST /api/advice/:id/alarm).
      canRing: !a.resolvedAt && a.status === 'requested', rings: (a.alarms || []).length, lastAlarmAt: a.lastAlarmAt || null, lastAlarmBy: (a.alarms || []).slice(-1)[0]?.byName || '',
    })),
  });
});
// @route POST /api/care/sessions/:id/advice  { query, urgent }  - ask the doctor from this session.
const askDoctor = asyncHandler(async (req, res) => {
  const session = await loadSession(req, { act: true });
  const query = text(req.body?.query, 3000);
  if (!query) fail('Write the question for the doctor');
  const urgent = Boolean(req.body?.urgent);
  const now = new Date();
  const advice = await require('../models/AdviceRequest').create({
    patient: session.patient, stage: session.phase, query: `${session.code} ${session.title} (day ${session.day}): ${query}`, askedAt: now, isUrgent: urgent,
    requestedBy: req.user._id, requestedByName: req.user.name, requestedByRole: req.user.role,
    timeline: [{ at: now, action: urgent ? 'Query raised (emergency) from the follow-up' : 'Query raised from the follow-up', details: query.slice(0, 1000), byName: req.user.name, byRole: req.user.role }],
  });
  session.doctorRequests.push({ advice: advice._id, level: urgent ? 'Asked (urgent)' : 'Asked', blockId: '', at: now });
  note(session, req.user, `Asked the doctor${urgent ? ' (urgent)' : ''}: ${query.slice(0, 200)}`);
  const server = req.app?.get?.('io');
  if (server) { server.to('advice:doctors').emit('advice:changed', { id: String(advice._id) }); ['enquiry:admins', 'enquiry:managers'].forEach((room) => server.to(room).emit('advice:changed', { id: String(advice._id) })); }
  await respond(req, res, session);
});

// @route GET /api/care/reminders  - the reminders popping up now for the signed-in person: the call time's (from 10
// minutes before the call) and their own, of the open sessions given to them. A call time set before these reminders
// were kept gets the same reminder until a call is recorded.
const myReminders = asyncHandler(async (req, res) => {
  const now = new Date();
  const soon = new Date(now.getTime() + C.CALL_LEAD_MS);
  const rows = mongoose.connection.readyState !== 1 ? [] : await CareSession.find({ assignee: req.user._id, status: { $in: C.OPEN }, $or: [
    { reminders: { $elemMatch: { doneAt: null, at: { $lte: now } } } },
    { callAt: { $ne: null, $lte: soon }, 'reminders.kind': { $ne: 'call' } },
  ] }).select('patient patientName patientCode phase kind code title day callAt reminders attempts.at attempts.calledAt').lean();
  res.json({ success: true, reminders: remindersOf(rows, now) });
});
const remindersOf = (rows, now = new Date()) => {
  const items = [];
  rows.forEach((s) => {
    const base = { sessionId: String(s._id), patientId: String(s.patient), patientName: s.patientName, patientCode: s.patientCode || '', phase: s.phase, code: s.code, title: s.title, callAt: s.callAt || null };
    const tracker = s.kind === 'tracker';
    (s.reminders || []).filter((r) => !r.doneAt && new Date(r.at) <= now && !(tracker && r.kind === 'call'))
      .forEach((r) => items.push({ ...base, id: `care-${r._id}`, kind: r.kind === 'call' ? 'call' : 'note', at: r.at, note: r.note }));
    if (s.callAt && !tracker && !(s.reminders || []).some((r) => r.kind === 'call')) {
      const from = new Date(new Date(s.callAt).getTime() - C.CALL_LEAD_MS);
      const called = (s.attempts || []).some((a) => new Date(a.at) >= from);
      if (from <= now && !called) items.push({ ...base, id: `care-call-${s._id}-${from.getTime()}`, kind: 'call', at: from, note: `Call the parent — call time ${C.istText(s.callAt)}` });
    }
  });
  return items.sort((a, b) => new Date(a.at) - new Date(b.at));
};

// Open sessions waiting on a person (sidebar count / Your pending work): red alert, overdue, today, no call time
// within 3 days, a reminder due, or on a leave day (for the Manager / Admin).
// Delayed: the call time / due day passed, or both reschedules used (red alert). These reach the Manager too.
const DELAYED = ['alert', 'overdue'];
const careWork = async (user, now = new Date()) => {
  if (mongoose.connection.readyState !== 1) return [];
  // Due within 3 days, or a reminder due, or (Manager / Admin) a reassign request waiting - whatever the day.
  const filter = { status: { $in: C.OPEN }, $or: [
    { targetDate: { $lte: C.addDays(C.dayOf(now), 3) } },
    { reminders: { $elemMatch: { doneAt: null, at: { $lte: now } } } },
    ...(manages(user) ? [{ 'reassignRequest.status': 'open' }] : []),
  ] };
  if (!seesAll(user)) filter.assignee = user._id;
  const rows = await CareSession.find(filter).select('patient patientName patientCode phase kind seq code title day targetDate callAt status owner ownerName assignee assigneeName reschedules cover reminders reassignRequest tracker').lean();
  const leaves = manages(user) ? await leavesFor(rows) : new Map();
  const overseer = seesAll(user);
  return rows.map((s) => viewOf(s, { now, leaves })).filter((s) => {
    const own = !overseer || mine(user, s);
    if (own && (WORK.includes(s.state) || s.reminderDue)) return true;
    return (overseer && DELAYED.includes(s.state)) || s.leave || (manages(user) && s.reassignAsked);
  })
    .sort((a, b) => ({ alert: 0, overdue: 1 }[a.state] ?? 2) - ({ alert: 0, overdue: 1 }[b.state] ?? 2) || String(a.dueDay).localeCompare(String(b.dueDay)));
};

// ---- The PCC's calendar ---------------------------------------------------------------------------------------------
// @route GET /api/care/calendar?user=&month=YYYY-MM  - one person's month: their sessions day by day and their leave.
// A PCC sees their own; Admin, Manager and Doctor any PCC's.
const PCC_ROLES = [ROLES.ASSISTANT_DOCTOR];
const calendar = asyncHandler(async (req, res) => {
  const userId = seesAll(req.user) && mongoose.isValidObjectId(req.query.user) ? req.query.user : String(req.user._id);
  const person = await User.findById(userId).select('name role').lean();
  if (!person) fail('Person not found', 404);
  const month = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? req.query.month : C.dayOf(new Date()).slice(0, 7);
  const from = `${month}-01`;
  const to = C.addDays(C.addDays(from, 32).slice(0, 7) + '-01', -1);
  // Only the sessions given to this person: one reassigned to a colleague (e.g. while on leave) leaves this calendar
  // and shows on the colleague's.
  const rows = await CareSession.find({ assignee: userId, targetDate: { $gte: C.addDays(from, -7), $lte: C.addDays(to, 7) } })
    .select('-form.answers -log').lean();
  const leaves = await leavesOf([userId], from, to);
  const now = new Date();
  const sessions = rows.map((s) => viewOf(s, { now, leaves })).filter((s) => s.dueDay >= from && s.dueDay <= to);
  // The old follow-ups / family sessions of this PCC's patients that month (done or still open; not the ones moved
  // to the Care Schedule), so the calendar shows everything.
  const Patient = require('../models/Patient');
  const oldOf = await Patient.find({ assignedDoctor: userId, isActive: { $ne: false }, $or: [{ 'stages.followUps.dateTime': { $gte: C.atTime(from, '00:00'), $lte: C.atTime(to, '23:59') } }, { 'stages.familySessions.dateTime': { $gte: C.atTime(from, '00:00'), $lte: C.atTime(to, '23:59') } }] })
    .select('patientName patientCode stages.number stages.followUps.dateTime stages.followUps.status stages.followUps.followUpType stages.followUps.convertedAt stages.familySessions.dateTime stages.familySessions.status stages.familySessions.convertedAt').lean();
  const old = [];
  oldOf.forEach((p) => (p.stages || []).forEach((stage) => {
    const add = (entry, type) => {
      if (!entry?.dateTime || entry.convertedAt) return;
      const day = C.dayOf(entry.dateTime);
      if (day < from || day > to) return;
      old.push({ patientId: String(p._id), patientName: p.patientName, patientCode: p.patientCode || '', phase: stage.number, at: entry.dateTime, day, type, status: entry.status });
    };
    (stage.followUps || []).forEach((e) => add(e, e.followUpType === 'tracker' ? 'tracker' : 'followup'));
    (stage.familySessions || []).forEach((e) => add(e, 'family'));
  }));
  const days = [];
  for (let day = from; day <= to; day = C.addDays(day, 1)) {
    days.push({ day, weekday: C.weekdayOf(day), closed: C.isOffDay(day), leave: leaveOn(leaves, userId, day), sessions: sessions.filter((s) => s.dueDay === day), old: old.filter((o) => o.day === day).sort((a, b) => new Date(a.at) - new Date(b.at)) });
  }
  const staff = seesAll(req.user) ? (await User.find({ role: { $in: PCC_ROLES }, isActive: { $ne: false } }).select('name').sort({ name: 1 }).lean()).map((u) => ({ id: String(u._id), name: u.name })) : [];
  res.json({ success: true, user: { id: String(person._id), name: person.name, role: person.role }, month, days, leaves: leaves.get(String(userId)) || [], staff, canMark: manages(req.user) || String(userId) === String(req.user._id) });
});

// @route POST /api/care/leaves  { user, from, to, reason }  - mark leave on a calendar (own, or anyone's by the Manager / Admin).
const markLeave = asyncHandler(async (req, res) => {
  const userId = req.body?.user && String(req.body.user) !== String(req.user._id) ? String(req.body.user) : String(req.user._id);
  if (userId !== String(req.user._id) && !manages(req.user)) fail('Only the Manager or Admin marks leave for someone else', 403);
  if (!mongoose.isValidObjectId(userId)) fail('Choose the person');
  const person = await User.findById(userId).select('name').lean();
  if (!person) fail('Person not found', 404);
  const from = String(req.body?.from || '');
  const to = String(req.body?.to || from);
  if (!C.validDay(from) || !C.validDay(to)) fail('Choose the leave dates');
  if (to < from) fail('The last day cannot be before the first day');
  if (C.diffDays(to, from) > 60) fail('Mark at most 60 days at a time');
  const StaffLeave = require('../models/StaffLeave');
  const overlap = await StaffLeave.findOne({ user: userId, removedAt: null, from: { $lte: to }, to: { $gte: from } }).lean();
  if (overlap) fail(`Leave is already marked ${overlap.from === overlap.to ? overlap.from : `${overlap.from} to ${overlap.to}`}`);
  const leave = await StaffLeave.create({ user: userId, userName: person.name, from, to, reason: text(req.body?.reason, 300), createdBy: req.user._id, createdByName: req.user.name });
  const affected = await CareSession.countDocuments({ assignee: userId, status: { $in: C.OPEN }, $or: [{ callAt: { $gte: C.atTime(from, '00:00'), $lte: C.atTime(to, '23:59') } }, { callAt: null, targetDate: { $gte: from, $lte: to } }] });
  req.app?.get?.('io')?.emit?.('care:changed', { leave: String(leave._id) });
  res.status(201).json({ success: true, leave, affected });
});

// @route DELETE /api/care/leaves/:id  - remove a marked leave (the PCC their own, the Manager / Admin anyone's).
const removeLeave = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) fail('Leave not found', 404);
  const StaffLeave = require('../models/StaffLeave');
  const leave = await StaffLeave.findById(req.params.id);
  if (!leave || leave.removedAt) fail('Leave not found', 404);
  if (String(leave.user) !== String(req.user._id) && !manages(req.user)) fail('Only the Manager or Admin removes someone else\'s leave', 403);
  Object.assign(leave, { removedAt: new Date(), removedByName: req.user.name });
  await leave.save();
  req.app?.get?.('io')?.emit?.('care:changed', { leave: String(leave._id) });
  res.json({ success: true });
});

// ---- Old patients onto the Care Schedule (utils/careConvert.js, utils/careMigration.js) -----------------------------
// @route GET /api/care/convert  (Admin / Manager) - what moving the old patients would do, phase by phase.
const convertPreview = asyncHandler(async (req, res) => {
  if (!manages(req.user)) fail('Only the Admin or Manager moves old patients to the Care Schedule', 403);
  const { oldPatients, previewRows } = require('../utils/careMigration');
  const rows = previewRows(await oldPatients(), new Date());
  const ready = rows.filter((r) => r.ok);
  res.json({
    success: true, rows,
    totals: { phases: rows.length, ready: ready.length, newSessions: ready.reduce((n, r) => n + r.items.length, 0), closed: ready.reduce((n, r) => n + r.close, 0) },
  });
});

// @route POST /api/care/convert  { items: [{ patientId, phase }] } or { all: true }  (Admin / Manager)
const convertRun = asyncHandler(async (req, res) => {
  if (!manages(req.user)) fail('Only the Admin or Manager moves old patients to the Care Schedule', 403);
  const wanted = Array.isArray(req.body?.items) ? req.body.items.slice(0, 500) : [];
  if (!req.body?.all && !wanted.length) fail('Choose the patients to move');
  const out = await require('../utils/careMigration').moveOldPatients({ user: req.user, all: Boolean(req.body?.all), wanted });
  req.app?.get?.('io')?.emit?.('care:changed', { converted: out.moved });
  res.json({ success: true, ...out });
});

module.exports = {
  uploadNotes,
  requestReassign, declineReassign,
  addReminder, updateReminder, sessionAdvice, askDoctor,
  convertPreview, convertRun,
  calendar, markLeave, removeLeave,
  sessionPhoneCalls, sessionCallRecording,
  listSessions, patientSessions, getSession, setCallTime, reschedule, addAttempt, markMissed, cancelSession, reopenSession, listStaff, assignSession,
  saveForm, completeSession, closeSession, careWork, viewOf, MISSED_REASONS, CLOSE_REASONS, ATTEMPT_LABEL, myReminders, remindersOf, completeUpload,
  completeTracker: completeUpload, createQuery, confirmQuery, QUERY_TOPICS, QUERY_RESULTS, markWhatsapp,
};
