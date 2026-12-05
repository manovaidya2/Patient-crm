// "Ready for Next Phase" page (asked 2026-12-05): the patients whose phase's medicine runs out within 10 days (or whose
// Care Schedule sessions are all closed). The PCC (their own patients), the Manager and the Admin call the parents,
// note whether they are ready for the next phase, and book its appointment straight into Reception's Appointment
// Management (an existing patient: Reception's registration puts the purchase into the next phase).
const mongoose = require('mongoose');
const Patient = require('../models/Patient');
const CareSession = require('../models/CareSession');
const NextPhasePlan = require('../models/NextPhasePlan');
const { asyncHandler } = require('../middleware/errorHandler');
const { ROLES } = require('../constants/roles');
const C = require('../utils/careSchedule');
const N = require('../utils/nextPhase');

const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode }); };
const text = (value, max = 1000) => String(value ?? '').trim().slice(0, max);
const SEES_ALL = [ROLES.ADMIN, ROLES.MANAGER];
const seesAll = (user) => SEES_ALL.includes(user?.role);
const PATIENT_FIELDS = 'patientName patientCode number alternateNumber guardianName relativeName age category centerName centerId assignedDoctor isActive '
  + 'stages.number stages.purchaseOrder stages.carePlan stages.transit.explanationDoctor';
const ids = (list) => (list || []).filter(Boolean).map(String);

// The phase's sessions in short: how many, how many still open, and its PCCs (owners / assignees).
const sessionsByPhase = async (patientIds) => {
  if (!patientIds.length) return new Map();
  const rows = await CareSession.aggregate([
    { $match: { patient: { $in: patientIds } } },
    { $group: {
      _id: { patient: '$patient', phase: '$phase' }, total: { $sum: 1 },
      open: { $sum: { $cond: [{ $in: ['$status', C.OPEN] }, 1, 0] } },
      people: { $addToSet: '$owner' }, assignees: { $addToSet: '$assignee' }, ownerName: { $last: '$ownerName' },
    } },
  ]);
  return new Map(rows.map((r) => [`${r._id.patient}:${r._id.phase}`, { total: r.total, open: r.open, people: [...ids(r.people), ...ids(r.assignees)], ownerName: r.ownerName || '' }]));
};
// The patient's PCC for this phase: Admin / Manager act on all; a PCC on the patients whose PCC they are.
const isTheirs = (user, patient, stage, sessions) => seesAll(user) || (user?.role === ROLES.ASSISTANT_DOCTOR
  && [patient.assignedDoctor, stage?.transit?.explanationDoctor, ...(sessions?.people || [])].filter(Boolean).map(String).includes(String(user._id)));

// The booked appointment as Reception has it now (date, arrival, registration), or removed.
const liveAppointments = async (plans) => {
  const entryIds = plans.map((p) => p.appointment?.entry).filter(Boolean);
  if (!entryIds.length) return new Map();
  const { RECEPTION_IDS } = require('../utils/receptionFlow');
  const entries = await require('../models/AppointmentManagementEntry').find({ _id: { $in: entryIds } }).select('appointmentDate values registration.status').lean();
  return new Map(entries.map((e) => [String(e._id), { date: e.appointmentDate, arrival: String((e.values || {})[RECEPTION_IDS.arrivalStatus] || ''), registration: e.registration?.status || '' }]));
};

const viewOf = ({ patient, stage, sessions, plan, live, today, user }) => {
  const end = N.phaseEndOf(stage.carePlan);
  const liveOne = plan?.appointment?.entry ? (live.get(String(plan.appointment.entry)) || { removed: true }) : null;
  return {
    key: `${patient._id}:${stage.number}`, patientId: String(patient._id), patientName: patient.patientName, patientCode: patient.patientCode || '',
    phase: stage.number, nextPhase: stage.number + 1, age: patient.age || '', parent: patient.guardianName || patient.relativeName || '',
    phone: patient.number || '', alternate: patient.alternateNumber || '', pccName: sessions?.ownerName || '',
    end, dueFrom: N.dueFromOf(end), daysLeft: end ? C.diffDays(end, today) : null,
    covered: C.coveredDays(stage.carePlan.parts || []), phaseDays: stage.carePlan.phaseDays || C.PHASE_DAYS,
    sessions: { total: sessions?.total || 0, open: sessions?.open || 0 },
    readiness: plan?.readiness ? { ...plan.readiness, label: N.READINESS_LABEL[plan.readiness.status] } : null,
    calls: (plan?.calls || []).map((c) => ({ ...c, id: String(c._id), label: N.OUTCOME_LABEL[c.outcome] || c.outcome, connected: c.outcome === 'connected' })).reverse(),
    appointment: plan?.appointment?.entry ? { ...plan.appointment, entry: String(plan.appointment.entry), live: liveOne } : null,
    state: N.stateOf(plan, liveOne), canAct: isTheirs(user, patient, stage, sessions), log: (plan?.log || []).slice(-20).reverse(),
  };
};

// @route GET /api/next-phase?view=due|booked|closed|all&q=
const listNextPhase = asyncHandler(async (req, res) => {
  const today = C.dayOf(new Date());
  const patients = await Patient.find({ isActive: { $ne: false }, 'stages.carePlan.parts.0': { $exists: true } }).select(PATIENT_FIELDS).lean();
  const candidates = patients.map((patient) => ({ patient, stage: N.latestPlanPhase(patient) })).filter(({ patient, stage }) => stage && !N.movedOn(patient, stage.number));
  const [byPhase, plans] = await Promise.all([
    sessionsByPhase(candidates.map((c) => c.patient._id)),
    NextPhasePlan.find({ patient: { $in: candidates.map((c) => c.patient._id) } }).lean(),
  ]);
  const planOf = new Map(plans.map((p) => [`${p.patient}:${p.phase}`, p]));
  const live = await liveAppointments(plans);
  const q = text(req.query.q, 80).toLowerCase();
  let rows = candidates.map(({ patient, stage }) => {
    const key = `${patient._id}:${stage.number}`;
    const sessions = byPhase.get(key);
    const plan = planOf.get(key);
    const end = N.phaseEndOf(stage.carePlan);
    if (!plan && !N.isDue({ end, today, total: sessions?.total, open: sessions?.open })) return null;
    if (!isTheirs(req.user, patient, stage, sessions)) return null;
    return viewOf({ patient, stage, sessions, plan, live, today, user: req.user });
  }).filter(Boolean);
  if (q) rows = rows.filter((r) => `${r.patientName} ${r.patientCode} ${r.phone}`.toLowerCase().includes(q));
  const counts = rows.reduce((acc, r) => { acc[r.state] = (acc[r.state] || 0) + 1; acc.all += 1; return acc; }, { due: 0, booked: 0, closed: 0, all: 0 });
  const view = ['due', 'booked', 'closed', 'all'].includes(req.query.view) ? req.query.view : 'due';
  if (view !== 'all') rows = rows.filter((r) => r.state === view);
  rows.sort((a, b) => (a.daysLeft ?? 999) - (b.daysLeft ?? 999) || a.patientName.localeCompare(b.patientName));
  res.json({ success: true, rows, counts, windowDays: N.WINDOW_DAYS, readiness: N.READINESS_LABEL, outcomes: N.OUTCOME_LABEL, modes: N.MODES });
});

// The patient's phase, checked for this user, and its record (made on the first save).
const loadPhase = async (req) => {
  if (!mongoose.isValidObjectId(req.params.patientId)) fail('Patient not found', 404);
  const patient = await Patient.findById(req.params.patientId).select(PATIENT_FIELDS).lean();
  if (!patient) fail('Patient not found', 404);
  const stage = (patient.stages || []).find((s) => s.number === Number(req.params.phase) && s.carePlan?.parts?.length);
  if (!stage) fail('This phase is not on the Care Schedule');
  const sessions = (await sessionsByPhase([patient._id])).get(`${patient._id}:${stage.number}`);
  if (!isTheirs(req.user, patient, stage, sessions)) fail("Only this patient's PCC (or the Manager / Admin) works this", 403);
  const plan = await NextPhasePlan.findOne({ patient: patient._id, phase: stage.number })
    || new NextPhasePlan({ patient: patient._id, patientName: patient.patientName, patientCode: patient.patientCode || '', phase: stage.number });
  return { patient, stage, sessions, plan };
};
const respond = async (req, res, { patient, stage, sessions, plan }, status = 200) => {
  await plan.save();
  const live = await liveAppointments([plan]);
  res.status(status).json({ success: true, row: viewOf({ patient, stage, sessions, plan: plan.toObject(), live, today: C.dayOf(new Date()), user: req.user }) });
};
const logLine = (plan, user, line) => plan.log.push({ at: new Date(), byName: user.name, text: line });

// @route POST /api/next-phase/:patientId/:phase/calls  { outcome, calledAt, minutes, note }  - a call about the next phase.
const addCall = asyncHandler(async (req, res) => {
  const loaded = await loadPhase(req);
  const outcome = N.OUTCOME_LABEL[req.body?.outcome] ? req.body.outcome : '';
  if (!outcome) fail('Choose what happened on the call');
  const calledAt = req.body?.calledAt ? new Date(req.body.calledAt) : new Date();
  if (Number.isNaN(calledAt.getTime()) || calledAt.getTime() > Date.now() + 5 * 60000) fail('The call time cannot be in the future');
  const note = text(req.body?.note, 2000);
  const minutes = outcome === 'connected' && req.body?.minutes !== '' && req.body?.minutes != null ? Math.max(0, Math.min(600, Math.round(Number(req.body.minutes) || 0))) : null;
  if (outcome === 'connected' && !note) fail('Write what was talked about');
  loaded.plan.calls.push({ calledAt, outcome, minutes, note, byName: req.user.name });
  logLine(loaded.plan, req.user, `Call: ${N.OUTCOME_LABEL[outcome]}${minutes != null ? ` (${minutes} min)` : ''}${note ? ` — ${note.slice(0, 200)}` : ''}`);
  await respond(req, res, loaded);
});

// @route POST /api/next-phase/:patientId/:phase/readiness  { status, note }  - ready for the next phase or not (why).
const setReadiness = asyncHandler(async (req, res) => {
  const loaded = await loadPhase(req);
  const status = N.READINESS_LABEL[req.body?.status] ? req.body.status : '';
  if (!status) fail('Choose whether the parents are ready for the next phase');
  const note = text(req.body?.note, 2000);
  if (status !== 'ready' && note.length < 3) fail('Write the details (why, and what was decided)');
  loaded.plan.readiness = { status, note, at: new Date(), byName: req.user.name };
  logLine(loaded.plan, req.user, `Next phase: ${N.READINESS_LABEL[status]}${note ? ` — ${note.slice(0, 200)}` : ''}`);
  await respond(req, res, loaded);
});

// @route POST /api/next-phase/:patientId/:phase/book  { date, time, mode, note }  - the next phase's appointment, made
// straight in Appointment Management on that date (an existing patient with their Patient ID).
const bookAppointment = asyncHandler(async (req, res) => {
  const loaded = await loadPhase(req);
  const { patient, stage, plan } = loaded;
  const Management = require('../models/AppointmentManagementEntry');
  if (plan.appointment?.entry && await Management.exists({ _id: plan.appointment.entry })) fail('The next phase appointment is already booked', 409);
  if (plan.readiness?.status === 'not_continuing') fail('Marked "Not continuing" — change that first');
  if (stage.number >= 6) fail('Phase 6 is the last phase');
  if (!patient.patientCode) fail('This patient has no Patient ID');
  const date = text(req.body?.date, 10);
  if (!C.validDay(date)) fail('Choose the appointment date');
  if (date < C.dayOf(new Date())) fail('The date cannot be in the past');
  if (C.isOffDay(date, await require('../utils/careService').clinicHolidays())) fail('The clinic is closed that day (Wednesday / holiday). Choose another day.');
  const time = text(req.body?.time, 5);
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) fail('Enter a valid time');
  const mode = N.MODES.includes(req.body?.mode) ? req.body.mode : N.MODES[0];
  const note = text(req.body?.note, 400);
  const { RECEPTION_IDS } = require('../utils/receptionFlow');
  const previous = await Management.findOne({ [`values.${RECEPTION_IDS.patientId}`]: patient.patientCode }).sort({ createdAt: -1 }).select('salesValues').lean();
  const salesValues = N.salesValuesFor({ patient, previous: previous?.salesValues || {}, time, mode, note, byName: req.user.name, phase: stage.number });
  const appointmentCode = `APT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 4).toUpperCase()}`;
  const entry = await Management.create({ appointmentDate: date, appointmentCode, entryAt: new Date(), consultationFee: null, salesValues, values: {}, createdBy: req.user._id, createdByName: req.user.name });
  try {
    await require('../models/SalesSheetAudit').create({ sheet: 'management', rowId: entry._id, appointmentCode, action: 'Management row created', details: `Next phase appointment booked by PCC (${patient.patientCode}, after Phase ${stage.number})`, changedBy: req.user._id, changedByName: req.user.name });
  } catch (error) { console.error('Next phase audit could not be saved:', error.message); }
  plan.appointment = { entry: entry._id, appointmentCode, date, time, mode, note, at: new Date(), byName: req.user.name };
  if (!plan.readiness) plan.readiness = { status: 'ready', note: '', at: new Date(), byName: req.user.name };
  logLine(plan, req.user, `Next phase appointment booked: ${date}${time ? ` ${time}` : ''} (${mode})${note ? ` — ${note}` : ''} · ${appointmentCode}`);
  const { dateRoom } = require('../realtime/salesSheetSocket');
  req.app?.get?.('io')?.to(dateRoom(date)).emit('sales-sheet:date-changed', { date });
  await respond(req, res, loaded, 201);
});

module.exports = { listNextPhase, addCall, setReadiness, bookAppointment, isTheirs };
