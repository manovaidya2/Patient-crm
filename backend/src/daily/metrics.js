// What each role did in a day, read from the records the CRM already keeps. Nothing is typed twice: a number here is
// the count of real records with the time and the person on them. One entry of METRICS[role] is
//   { key, label, what, group, live?, noLog?, run(ctx) -> [record] }     (run may return null: the line does not apply)
// and one record is
//   { at, title, detail, tag, came, cameWhat, due, began, took, wait, steps, href, what }
//     title  for whom (patient)          detail  what is on the record (number, amount, note)
//     took   seconds the work itself took (a call, a session: start to end), when the CRM knows it
//     came   when the work reached the person, `cameWhat` the step that brought it (and who did it)
//     due    when it was planned for: a day ('YYYY-MM-DD') or a moment; the screen says on time or how late
//     began  when the person started it, when the CRM keeps that
//     wait   seconds it was pending: from `came` to `at` (not set where that is not a delay, as for a call)
//     steps  the whole way of a query: [{ what, at, by }], the last one { what, open: true } while it is not closed
//     tookInCalls  the time is already on the calls of the same session, so a total does not add it again
//     href   the CRM page of the record   what    the work in words, when it differs from the line's `what`
// ctx = { user: { _id, name }, day, from, to } (`to` is the report time, so a morning report counts the morning only).
// group: 'done' work finished in the period | 'due' work that was due that day (live: its state is read now).
// noLog: the line repeats records of another line, so the day's log leaves it out.
// Where a record keeps only the person's name (most older steps do), the name is matched; where it keeps the user
// id, the id is. Work the CRM does not record is not guessed: the person adds it (DailyWork) or ticks it (DailyItem).
const { ROLES } = require('../constants/roles');
const SalesAppointment = require('../models/SalesAppointment');
const AppointmentManagementEntry = require('../models/AppointmentManagementEntry');
const SalesSheetAudit = require('../models/SalesSheetAudit');
const ConsultationReceipt = require('../models/ConsultationReceipt');
const RecordRoom = require('../models/RecordRoom');
const { ReceptionEntry } = require('../models/ReceptionRegister');
const ReceptionistChecklistRecord = require('../models/ReceptionistChecklistRecord');
const PackageNotBoughtPatient = require('../models/PackageNotBoughtPatient');
const DigitalPurchaseOrder = require('../models/DigitalPurchaseOrder');
const PurchaseOrder = require('../models/PurchaseOrder');
const Patient = require('../models/Patient');
const MedicineJob = require('../models/MedicineJob');
const StockTransaction = require('../models/StockTransaction');
const CareSession = require('../models/CareSession');
const NextPhasePlan = require('../models/NextPhasePlan');
const PhoneCall = require('../models/PhoneCall');
const PhoneCallDevice = require('../models/PhoneCallDevice');
const Q = require('./queries');
const { STAGES } = require('../utils/medicineJobFlow');
const { clockOf, dayOf } = require('./time');

const PATIENT_NAME_FIELD = '6ab7b2adbf916b34dfd9f5f7'; // "Patient Name" of the appointment sheets (utils/fixedColumns.js)
const valueOf = (map, id) => (map instanceof Map ? map.get(id) : map?.[id]) || '';
const apptName = (row) => valueOf(row.salesValues, PATIENT_NAME_FIELD) || valueOf(row.values, PATIENT_NAME_FIELD) || row.appointmentCode || 'Appointment';
const within = (c) => ({ $gte: c.from, $lt: c.to });
const inside = (c, date) => Boolean(date) && new Date(date) >= c.from && new Date(date) < c.to;
const sameName = (c, name) => Boolean(name) && String(name).trim().toLowerCase() === String(c.user.name || '').trim().toLowerCase();
const sameId = (c, id) => Boolean(id) && String(id) === String(c.user._id);
const join = (...parts) => parts.filter(Boolean).join(' · ');
const rupees = (n) => (Number.isFinite(Number(n)) ? `₹${Number(n).toLocaleString('en-IN')}` : '');
const words = (value) => String(value || '').replace(/_/g, ' ');
const patientLabel = (p) => `${p.patientName || 'Patient'}${p.patientCode ? ` (${p.patientCode})` : ''}`;
const STAGE_LABEL = Object.fromEntries(STAGES.map((s) => [s.key, s.label]));

// Seconds between two moments; nothing when one is missing or they are in the wrong order.
const secondsBetween = (start, end) => {
  if (!start || !end) return null;
  const seconds = Math.round((new Date(end) - new Date(start)) / 1000);
  return seconds > 0 ? seconds : null;
};
// How long work took. Over 6 hours means the end was marked much later, so it is not shown as working time.
const tookBetween = (start, end) => { const s = secondsBetween(start, end); return s && s <= 6 * 3600 ? s : null; };
const item = (at, title, detail = '', tag = '', { came = null, cameWhat = '', noWait = false, ...extra } = {}) => {
  const known = came && (!at || new Date(came) <= new Date(at)); // a step marked later than the work itself did not bring it
  return { at, title: String(title || '').slice(0, 120), detail: String(detail || '').slice(0, 300), tag: String(tag || ''), ...extra, came: known ? came : null, cameWhat: known ? cameWhat : '', wait: known && !noWait ? secondsBetween(came, at) : null };
};
const by = (what, name) => (name ? `${what} by ${name}` : what);
// A calendar day in words: '2026-12-16' -> '16 Dec 2026'.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayWords = (day) => (/^\d{4}-\d{2}-\d{2}$/.test(day || '') ? `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}` : String(day || ''));
const visitOn = (row) => (row.appointmentDate ? `Visit on ${dayWords(row.appointmentDate)}` : '');

// ---- shared readers ----
// Calls logged on an appointment (the Sales call log, or Reception's confirmation call log).
const appointmentCalls = async (c, Model, field) => {
  const rows = await Model.find({ [field]: { $elemMatch: { calledBy: c.user._id, calledAt: within(c) } } })
    .select(`values ${Model === SalesAppointment ? '' : 'salesValues '}appointmentCode appointmentDate createdAt createdByName ${field}`).lean();
  return rows.flatMap((row) => (row[field] || []).filter((call) => sameId(c, call.calledBy) && inside(c, call.calledAt))
    .map((call) => item(call.calledAt, apptName(row), join(visitOn(row), call.notes), words(call.status), { came: row.createdAt, cameWhat: by('Booked', row.createdByName), noWait: true })));
};
const ARRIVAL_ACTIONS = ['Arrival marked', 'Online consultation marked'];
// Steps of the appointment sheet audit done by this person (the audit keeps the user id), with the patient's name.
const audits = async (c, filter) => {
  const rows = await SalesSheetAudit.find({ changedBy: c.user._id, action: filter, createdAt: within(c) }).select('sheet rowId appointmentCode action details createdAt').lean();
  if (!rows.length) return [];
  const ids = (sheet) => rows.filter((r) => r.sheet === sheet).map((r) => r.rowId);
  const [visits, sales] = await Promise.all([
    AppointmentManagementEntry.find({ _id: { $in: ids('management') } }).select(`appointmentDate values.${PATIENT_NAME_FIELD} salesValues.${PATIENT_NAME_FIELD}`).lean(),
    SalesAppointment.find({ _id: { $in: ids('sales') } }).select(`values.${PATIENT_NAME_FIELD}`).lean(),
  ]);
  const names = new Map([...visits, ...sales].map((r) => [String(r._id), apptName(r)]));
  const visitDay = new Map(visits.map((r) => [String(r._id), r.appointmentDate]));
  return rows.map((a) => {
    const name = names.get(String(a.rowId));
    return item(a.createdAt, name && name !== 'Appointment' ? name : a.appointmentCode || 'Appointment', join(a.appointmentCode, a.details), a.action, ARRIVAL_ACTIONS.includes(a.action) && visitDay.get(String(a.rowId)) ? { due: visitDay.get(String(a.rowId)) } : {});
  });
};
// A visit step of the Appointments board, with how long it ran (start to end) and how long the patient waited before it.
const visitStep = async (c, step, { tag = '', start = '', before = '', cameWhat = '' } = {}) => {
  const at = `visitFlow.${step}At`; const byName = `visitFlow.${step}ByName`;
  const rows = await AppointmentManagementEntry.find({ [at]: within(c), [byName]: c.user.name }).select('values salesValues appointmentCode appointmentDate visitFlow').lean();
  return rows.map((row) => {
    const flow = row.visitFlow || {}; const end = flow[`${step}At`]; const began = start ? flow[`${start}At`] : null;
    const record = item(end, apptName(row), row.appointmentCode, tag, { took: began ? tookBetween(began, end) : null, began: began || null, came: before ? flow[`${before}At`] : null, cameWhat: before ? by(cameWhat, flow[`${before}ByName`]) : '' });
    // The patient waited until the step was started, not until it was finished.
    return began && record.came ? { ...record, wait: secondsBetween(record.came, began) } : record;
  });
};
// A dated step of a purchase order. `from` is the field of the step before it.
const poStep = async (c, at, byField, { from = '', cameWhat = () => '', detail = () => '' } = {}) => (await PurchaseOrder.find({ [at]: within(c), [byField]: c.user.name })
  .select('patientName patientCode poNumber amount phase createdAt detailsVerifiedAt paymentVerifiedAt rejectedAt rejectReason medicineRequestedAt createdByName paymentVerifiedByName').lean())
  .map((po) => item(po[at], patientLabel(po), join(po.poNumber, rupees(po.amount), detail(po)), '', { came: from ? po[from] : null, cameWhat: from ? cameWhat(po) : '', href: `/admin/purchase-orders/${po._id}` }));
const poMade = (po) => by('PO made', po.createdByName);
// A dated step kept on a patient's phase (In Transit tracking): pick(stage) -> [{ at, byName | byId, detail, tag, came, cameWhat, due ... }].
const patientSteps = async (c, path, pick, select = 'stages.transit stages.medicineRequests.courier stages.medicineRequests.madeAt stages.payments') => {
  const rows = await Patient.find({ [path]: within(c) }).select(`patientName patientCode ${select}`).lean();
  return rows.flatMap((p) => (p.stages || []).flatMap((stage) => pick(stage) || [])
    .filter((x) => inside(c, x.at) && (x.byId ? sameId(c, x.byId) : sameName(c, x.byName)))
    .map(({ at, byId, byName, detail, tag, ...x }) => item(at, patientLabel(p), detail, tag, { ...x, href: `/admin/patients/${p._id}` })));
};
// The fulfilment steps of medicine jobs done by this person. The work came to them when the step before it was done,
// so it reads "came 10:05, preparation done by Mohan; done 10:45; pending 40 min".
const JOB_FIELDS = 'patientName patientCode poNumber createdAt requestedAt requestedByName supplyPlan stages.key stages.doneAt stages.doneByName stages.notes';
const stepBefore = (job, stage) => {
  const earlier = (job.stages || []).filter((s) => s.doneAt && s.key !== stage.key && new Date(s.doneAt) <= new Date(stage.doneAt)).sort((a, b) => new Date(b.doneAt) - new Date(a.doneAt))[0];
  if (earlier) return { came: earlier.doneAt, cameWhat: by(`${STAGE_LABEL[earlier.key] || earlier.key} done`, earlier.doneByName) };
  return { came: job.requestedAt || job.createdAt || null, cameWhat: by('Medicine requested', job.requestedByName) };
};
const jobSteps = async (c, keys) => {
  const rows = await MedicineJob.find({ stages: { $elemMatch: { doneAt: within(c), doneByName: c.user.name, ...(keys ? { key: { $in: keys } } : {}) } } }).select(JOB_FIELDS).lean();
  return rows.flatMap((job) => (job.stages || []).filter((s) => inside(c, s.doneAt) && sameName(c, s.doneByName) && (!keys || keys.includes(s.key))).map((stage) => ({ job, stage })));
};
const askedOn = (job) => (job.requestedAt ? by(`requested ${dayWords(dayOf(job.requestedAt))}`, job.requestedByName) : '');
const jobItem = ({ job, stage }, tag = '', detail = '') => item(stage.doneAt, patientLabel(job), join(job.poNumber, askedOn(job), detail, stage.notes), tag, { ...stepBefore(job, stage), href: `/admin/medicine-jobs/${job._id}` });
const jobEvents = async (c, pattern) => {
  const rows = await MedicineJob.find({ events: { $elemMatch: { at: within(c), byName: c.user.name, action: pattern } } }).select(`${JOB_FIELDS} events`).lean();
  return rows.flatMap((job) => (job.events || []).filter((e) => inside(c, e.at) && sameName(c, e.byName) && pattern.test(e.action))
    .map((e) => item(e.at, patientLabel(job), join(job.poNumber, e.details), e.action, { ...stepBefore(job, { key: '', doneAt: e.at }), href: `/admin/medicine-jobs/${job._id}` })));
};

// ---- the roles ----
const SALES = [
  { key: 'sales.booked', label: 'Appointments booked', what: 'Appointment booked', run: async (c) => (await SalesAppointment.find({ createdBy: c.user._id, createdAt: within(c) }).select('values appointmentCode appointmentDate rescheduledFromDate createdAt').lean())
    .map((a) => item(a.createdAt, apptName(a), join(visitOn(a), a.appointmentCode), a.rescheduledFromDate ? 'rescheduled booking' : 'new booking')) },
  { key: 'sales.calls', label: 'Calls to parents', what: 'Call to parent', run: (c) => appointmentCalls(c, SalesAppointment, 'salesCallHistory') },
  { key: 'sales.notComing', label: 'Marked not coming', what: 'Marked not coming', run: async (c) => (await SalesAppointment.find({ notComingAt: within(c), notComingByName: c.user.name }).select('values appointmentCode appointmentDate createdAt createdByName notComingAt notComingReason').lean())
    .map((a) => item(a.notComingAt, apptName(a), join(visitOn(a), a.notComingReason), '', { came: a.createdAt, cameWhat: by('Booked', a.createdByName), noWait: true })) },
  { key: 'sales.rescheduled', label: 'Appointments rescheduled', what: 'Appointment rescheduled', run: async (c) => (await SalesAppointment.find({ rescheduledAt: within(c), rescheduledByName: c.user.name }).select('values appointmentCode appointmentDate createdAt createdByName rescheduledAt rescheduledTo').lean())
    .map((a) => item(a.rescheduledAt, apptName(a), join(`Was on ${dayWords(a.appointmentDate)}`, a.rescheduledTo ? `moved to ${dayWords(a.rescheduledTo)}` : ''), '', { came: a.createdAt, cameWhat: by('Booked', a.createdByName), noWait: true })) },
  { key: 'sales.dueToday', label: 'My bookings visiting today', group: 'due', live: true, run: async (c) => (await SalesAppointment.find({ createdBy: c.user._id, appointmentDate: c.day }).select('values appointmentCode appointmentDate status acceptedAt createdAt').lean())
    .map((a) => item(a.createdAt, apptName(a), a.appointmentCode, a.status === 'active' ? (a.acceptedAt ? 'accepted by reception' : 'not accepted yet') : words(a.status))) },
];

// Audit actions that another Reception line already counts; everything else they change on the sheet is listed too.
const COUNTED_ACTIONS = ['Arrival marked', 'Online consultation marked', 'Registration sent', 'Call logged', 'Sales call logged', 'Appointment accepted', 'Management row created'];
const registerName = (entry) => { const values = Object.entries(entry.values || {}); return (values.find(([key, v]) => /name/i.test(key) && v) || values.find(([, v]) => v) || [])[1] || 'Entry'; };
const REGISTER_WHAT = { visitors: 'Visitor entered', 'incoming-couriers': 'Incoming courier entered', 'outgoing-couriers': 'Outgoing courier entered' };
const RECEPTION = [
  { key: 'rec.calls', label: 'Confirmation calls', what: 'Confirmation call', run: async (c) => [...await appointmentCalls(c, SalesAppointment, 'callHistory'), ...await appointmentCalls(c, AppointmentManagementEntry, 'callHistory')] },
  { key: 'rec.accepted', label: 'Appointments accepted from Sales', what: 'Appointment accepted', run: async (c) => (await SalesAppointment.find({ acceptedBy: c.user._id, acceptedAt: within(c) }).select('values appointmentCode appointmentDate acceptedAt createdAt createdByName').lean())
    .map((a) => item(a.acceptedAt, apptName(a), visitOn(a), '', { came: a.createdAt, cameWhat: by('Booked', a.createdByName) })) },
  { key: 'rec.direct', label: 'Direct appointments added', what: 'Direct appointment added', run: async (c) => (await AppointmentManagementEntry.find({ createdBy: c.user._id, sourceAppointment: null, createdAt: within(c) }).select('values salesValues appointmentCode appointmentDate createdAt').lean())
    .map((a) => item(a.createdAt, apptName(a), join(visitOn(a), a.appointmentCode))) },
  { key: 'rec.arrivals', label: 'Arrivals marked', what: 'Arrival marked', run: (c) => audits(c, { $in: ARRIVAL_ACTIONS }) },
  { key: 'rec.registrations', label: 'Registrations sent to Post Counsellor', what: 'Registration sent', run: (c) => audits(c, { $in: ['Registration sent'] }) },
  { key: 'rec.receipts', label: 'Consultation fees recorded', what: 'Consultation fee recorded', run: async (c) => (await ConsultationReceipt.find({ recordedBy: c.user._id, createdAt: within(c) }).select('patientName amount createdAt cancelledAt').lean())
    .map((r) => item(r.createdAt, r.patientName, rupees(r.amount), r.cancelledAt ? 'cancelled' : '')) },
  { key: 'rec.recordRoom', label: 'Files uploaded to Record Room', what: 'Record Room upload', run: async (c) => (await RecordRoom.find({ documents: { $elemMatch: { uploadedAt: within(c), uploadedByName: c.user.name } } }).select('patientName documents.uploadedAt documents.uploadedByName documents.fileName').lean())
    .flatMap((r) => (r.documents || []).filter((d) => inside(c, d.uploadedAt) && sameName(c, d.uploadedByName)).map((d) => item(d.uploadedAt, r.patientName, d.fileName))) },
  { key: 'rec.registers', label: 'Visitor and courier entries', what: 'Register entry', run: async (c) => (await ReceptionEntry.find({ createdAt: within(c), createdByName: c.user.name }).select('kind values createdAt').lean())
    .map((e) => item(e.createdAt, registerName(e), '', e.kind === 'visitors' ? 'visitor' : words(e.kind).replace(/-/g, ' '), { what: REGISTER_WHAT[e.kind] })) },
  { key: 'rec.checklist', label: 'Reception checklist items done', what: 'Checklist item done', run: async (c) => (await ReceptionistChecklistRecord.find({ receptionist: c.user._id, date: c.day, completed: true, completedAt: { $lt: c.to } }).populate('item', 'label').select('item completedAt note reviewVerdict').lean())
    .map((r) => item(r.completedAt, r.item?.label || 'Checklist item', r.note, r.reviewVerdict === 'not_ok' ? 'marked not ok' : '')) },
  { key: 'rec.sheet', label: 'Other changes on the appointment sheets', what: 'Sheet change', run: (c) => audits(c, { $nin: COUNTED_ACTIONS }) },
];

// Where the visit's steps were not saved, the visit day itself is when the work was planned for.
const afterOpd = (e) => (e.visitFlow?.opdCompletedAt ? { came: e.visitFlow.opdCompletedAt, cameWhat: by('OPD completed', e.visitFlow.opdCompletedByName) } : { due: e.appointmentDate || null });
const POST_COUNSELLOR = [
  { key: 'pc.sessions', label: 'Post-counselling sessions completed', what: 'Post-counselling session', run: (c) => visitStep(c, 'postCounsellingCompleted', { start: 'postCounsellingStarted', before: 'opdCompleted', cameWhat: 'OPD completed' }) },
  { key: 'pc.records', label: 'Post-counselling records saved', what: 'Post-counselling record saved', run: async (c) => (await AppointmentManagementEntry.find({ 'postCounseling.savedBy': c.user._id, 'postCounseling.savedAt': within(c) }).select('values salesValues appointmentCode appointmentDate visitFlow.opdCompletedAt visitFlow.opdCompletedByName postCounseling.savedAt').lean())
    .map((e) => item(e.postCounseling?.savedAt, apptName(e), join(e.appointmentCode, visitOn(e)), '', afterOpd(e))) },
  { key: 'pc.outcomes', label: 'Decisions recorded (bought / not bought)', what: 'Decision recorded', run: async (c) => (await AppointmentManagementEntry.find({ 'postCounseling.outcome.at': within(c), 'postCounseling.outcome.byName': c.user.name }).select('values salesValues appointmentCode appointmentDate visitFlow.opdCompletedAt visitFlow.opdCompletedByName postCounseling.outcome').lean())
    .map((e) => item(e.postCounseling?.outcome?.at, apptName(e), join(e.appointmentCode, visitOn(e)), e.postCounseling?.outcome?.kind === 'converted' ? 'treatment bought' : 'not bought', afterOpd(e))) },
  { key: 'pc.pos', label: 'Purchase orders made', what: 'Purchase order made', run: (c) => poStep(c, 'createdAt', 'createdByName', { detail: (po) => `phase ${po.phase}` }) },
  { key: 'pc.digitalPo', label: 'Digital PO links sent', what: 'Digital PO sent', run: async (c) => (await DigitalPurchaseOrder.find({ createdBy: c.user._id, createdAt: within(c) }).select('ref status createdAt snapshot.patient.name snapshot.patient.patientId signed.at').lean())
    .map((d) => item(d.createdAt, patientLabel({ patientName: d.snapshot?.patient?.name, patientCode: d.snapshot?.patient?.patientId }), join(d.ref, d.signed?.at ? `signed ${dayWords(dayOf(d.signed.at))}` : ''), words(d.status))) },
  { key: 'pc.followUps', label: 'Not-bought follow-ups done', what: 'Not-bought follow-up', run: async (c) => (await PackageNotBoughtPatient.find({ followUps: { $elemMatch: { completedAt: within(c), completedByName: c.user.name } } }).select('patientName followUps').lean())
    .flatMap((p) => (p.followUps || []).filter((f) => inside(c, f.completedAt) && sameName(c, f.completedByName)).map((f) => item(f.completedAt, p.patientName, f.completionDetails || f.notes, '', { due: f.dateTime || null, came: f.createdAt || null, cameWhat: by('Follow-up planned', f.createdByName), noWait: true }))) },
];

// When the phase came to In Transit, for work without a nearer step before it.
const entered = (s) => ({ came: s.transit?.enteredAt || null, cameWhat: 'Came to In Transit' });
// The delivery before a moment: the PCC is chosen after the medicine reached the patient.
const lastDelivery = (s, at) => {
  const last = (s.medicineRequests || []).map((r) => r.courier).filter((x) => x?.deliveredAt && at && new Date(x.deliveredAt) <= new Date(at)).sort((a, b) => new Date(b.deliveredAt) - new Date(a.deliveredAt))[0];
  return last ? { came: last.deliveredAt, cameWhat: by('Medicine delivered', last.deliveredByName) } : entered(s);
};
const IN_TRANSIT = [
  { key: 'it.payments', label: 'Payments added', what: 'Payment added', run: (c) => patientSteps(c, 'stages.payments.createdAt', (s) => (s.payments || []).map((p) => ({ at: p.createdAt, byId: p.recordedBy || 'none', detail: join(rupees(p.amount), words(p.paymentMode), p.utr ? `UTR ${p.utr}` : ''), tag: words(p.approvalStatus) })), 'stages.payments') },
  { key: 'it.payVerified', label: 'Payments verified', what: 'Payment verified', run: (c) => patientSteps(c, 'stages.payments.approvedAt', (s) => (s.payments || []).map((p) => ({ at: p.approvedAt, byName: p.approvedByName, detail: join(rupees(p.amount), words(p.paymentMode)), came: p.createdAt, cameWhat: by('Payment added', p.recordedByName) })), 'stages.payments') },
  { key: 'it.poDetails', label: 'PO details verified', what: 'PO details verified', run: (c) => poStep(c, 'detailsVerifiedAt', 'detailsVerifiedByName', { from: 'createdAt', cameWhat: poMade }) },
  { key: 'it.poPayment', label: 'PO payments verified', what: 'PO payment verified', run: (c) => poStep(c, 'paymentVerifiedAt', 'paymentVerifiedByName', { from: 'createdAt', cameWhat: poMade }) },
  { key: 'it.poRejected', label: 'POs sent back (rejected)', what: 'PO sent back', run: (c) => poStep(c, 'rejectedAt', 'rejectedByName', { from: 'createdAt', cameWhat: poMade, detail: (po) => po.rejectReason }) },
  { key: 'it.medicineRequested', label: 'Medicine requests sent', what: 'Medicine requested', run: (c) => poStep(c, 'medicineRequestedAt', 'medicineRequestedByName', { from: 'paymentVerifiedAt', cameWhat: (po) => by('Payment verified', po.paymentVerifiedByName) }) },
  { key: 'it.calls', label: 'Calls to patients', what: 'Call to patient', run: (c) => patientSteps(c, 'stages.transit.calls.at', (s) => (s.transit?.calls || []).map((call) => ({ at: call.at, byName: call.byName, detail: join(call.notes, call.nextCallAt ? `call again on ${dayWords(dayOf(call.nextCallAt))}, ${clockOf(call.nextCallAt)}` : ''), due: call.dueAt || null, ...(call.dueAt ? {} : { ...entered(s), noWait: true }), tag: words(call.outcome) })), 'stages.transit') },
  { key: 'it.scheduled', label: 'Deliveries planned (pickup / courier)', what: 'Delivery planned', run: (c) => patientSteps(c, 'stages.transit.fulfilmentSetAt', (s) => [{ at: s.transit?.fulfilmentSetAt, byName: s.transit?.fulfilmentSetByName, tag: s.transit?.fulfilmentMode, ...(s.transit?.callsDoneAt && new Date(s.transit.callsDoneAt) <= new Date(s.transit.fulfilmentSetAt) ? { came: s.transit.callsDoneAt, cameWhat: by('Calls to the patient finished', s.transit.callsDoneByName) } : entered(s)) }]) },
  { key: 'it.releaseAsked', label: 'Medicine release asked', what: 'Release asked', run: async (c) => (await MedicineJob.find({ 'releaseRequest.requestedAt': within(c), 'releaseRequest.requestedByName': c.user.name }).select(`${JOB_FIELDS} releaseRequest.requestedAt releaseRequest.requestNote`).lean())
    .map((j) => item(j.releaseRequest?.requestedAt, patientLabel(j), join(j.poNumber, j.releaseRequest?.requestNote), '', { ...stepBefore(j, { key: '', doneAt: j.releaseRequest?.requestedAt }), href: `/admin/medicine-jobs/${j._id}` })) },
  { key: 'it.dispatched', label: 'Medicines dispatched / handed over', what: 'Medicine dispatched', run: (c) => patientSteps(c, 'stages.medicineRequests.courier.dispatchedAt', (s) => (s.medicineRequests || []).map((r) => ({ at: r.courier?.dispatchedAt, byName: r.courier?.dispatchedByName, detail: join(r.courier?.courierPartner, r.courier?.trackingNumber ? `tracking ${r.courier.trackingNumber}` : ''), tag: r.courier?.deliveryMode === 'self' ? 'pickup' : r.courier?.deliveryMode || 'courier', came: r.madeAt, cameWhat: 'Medicine ready' }))) },
  { key: 'it.delivered', label: 'Deliveries confirmed', what: 'Delivery confirmed', run: (c) => patientSteps(c, 'stages.medicineRequests.courier.deliveredAt', (s) => (s.medicineRequests || []).map((r) => ({ at: r.courier?.deliveredAt, byName: r.courier?.deliveredByName, detail: r.courier?.receivedByName ? `received by ${r.courier.receivedByName}` : '', tag: (r.courier?.deliveryProofUrl || r.courier?.deliveryProofImages?.length) ? 'with proof photo' : 'no proof photo', ...(r.courier?.dispatchedAt ? { came: r.courier.dispatchedAt, cameWhat: by('Dispatched', r.courier.dispatchedByName) } : { came: s.transit?.fulfilmentSetAt, cameWhat: by('Delivery planned', s.transit?.fulfilmentSetByName) }) }))) },
  { key: 'it.pccAssigned', label: 'PCC assigned', what: 'PCC assigned', run: (c) => patientSteps(c, 'stages.transit.assignedAt', (s) => [{ at: s.transit?.assignedAt, byName: s.transit?.assignedByName, ...lastDelivery(s, s.transit?.assignedAt) }]) },
];

const MEDICINE = [
  { key: 'md.steps', label: 'Medicine steps done', what: 'Medicine step', run: async (c) => (await jobSteps(c)).map((x) => ({ ...jobItem(x, STAGE_LABEL[x.stage.key] || x.stage.key), what: STAGE_LABEL[x.stage.key] || 'Medicine step' })) },
  { key: 'md.released', label: 'Medicines released to In Transit', noLog: true, run: async (c) => (await jobSteps(c, ['release'])).map(({ job, stage }) => item(stage.doneAt, patientLabel(job), job.poNumber, '', { came: job.requestedAt, cameWhat: by('Medicine requested', job.requestedByName), href: `/admin/medicine-jobs/${job._id}` })) },
  { key: 'md.returned', label: 'Requests sent back to In Transit', what: 'Request sent back', run: async (c) => (await MedicineJob.find({ returns: { $elemMatch: { at: within(c), byName: c.user.name } } }).select('patientName patientCode poNumber requestedAt requestedByName returns').lean())
    .flatMap((j) => (j.returns || []).filter((r) => inside(c, r.at) && sameName(c, r.byName)).map((r) => item(r.at, patientLabel(j), join(j.poNumber, r.reason), '', { came: j.requestedAt, cameWhat: by('Medicine requested', j.requestedByName), href: `/admin/medicine-jobs/${j._id}` }))) },
  { key: 'md.stock', label: 'Stock entries made', what: 'Stock entry', run: async (c) => (await StockTransaction.find({ createdAt: within(c), byName: c.user.name }).select('code type quantity createdAt').lean())
    .map((t) => item(t.createdAt, t.code || 'Stock item', `Quantity ${t.quantity}`, words(t.type))) },
  { key: 'md.opd', label: 'OPD start / complete marked', what: 'OPD marked', run: async (c) => [
    ...(await visitStep(c, 'opdStarted', { tag: 'started', before: 'historyTaken', cameWhat: 'History taken' })).map((r) => ({ ...r, what: 'OPD started' })),
    ...(await visitStep(c, 'opdCompleted', { tag: 'completed', start: 'opdStarted', before: 'historyTaken', cameWhat: 'History taken' })).map((r) => ({ ...r, what: 'OPD completed' })),
  ] },
];

const kindOf = (code) => ({ FCF: 'foundation session', FU: 'follow-up', FS: 'family session', DT: 'progress tracker', QF: 'query follow-up' }[String(code || '').split('-')[0]] || 'session');
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const times = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const sessionHref = (s) => `/admin/care-schedule/session/${s._id}`;
const sessionName = (s) => patientLabel(s);
const PCC = [
  { key: 'pcc.due', label: 'Care sessions due today', group: 'due', live: true, run: async (c) => (await CareSession.find({ assignee: c.user._id, targetDate: c.day, status: { $ne: 'cancelled' } }).select('patientName patientCode code status callAt targetDate completedAt').lean())
    .map((s) => item(s.callAt || null, sessionName(s), join(s.code, kindOf(s.code)), s.status === 'completed' ? 'done' : s.status === 'missed' ? 'missed' : 'not done yet', { due: s.callAt || s.targetDate, doneAt: s.completedAt || null, href: sessionHref(s) })) },
  { key: 'pcc.sessions', label: 'Follow-ups and family sessions done', what: 'Session done', run: async (c) => (await CareSession.find({ completedBy: c.user._id, completedAt: within(c) }).select('patientName patientCode code completedAt targetDate attempts.outcome attempts.durationSec form.startedAt form.durationSec').lean())
    .map((s) => {
      const talked = (s.attempts || []).filter((a) => a.outcome === 'connected').reduce((sum, a) => sum + (a.durationSec || 0), 0);
      return item(s.completedAt, sessionName(s), join(s.code, times((s.attempts || []).length, 'call')), kindOf(s.code), { due: s.targetDate, began: s.form?.startedAt || null, took: talked || s.form?.durationSec || null, tookInCalls: talked > 0, href: sessionHref(s), what: `${capital(kindOf(s.code))} done` });
    }) },
  { key: 'pcc.calls', label: 'Calls to parents', what: 'Call to parent', run: async (c) => (await CareSession.find({ attempts: { $elemMatch: { by: c.user._id, calledAt: within(c) } } }).select('patientName patientCode code targetDate attempts').lean())
    .flatMap((s) => (s.attempts || []).map((a, index) => ({ a, n: index + 1 })).filter(({ a }) => sameId(c, a.by) && inside(c, a.calledAt))
      .map(({ a, n }) => item(a.calledAt, sessionName(s), join(`${s.code} ${kindOf(s.code)}`, `try ${n}`, a.note), words(a.outcome), { due: s.targetDate, took: a.durationSec || null, href: sessionHref(s), ...(a.phoneCall ? { phone: String(a.phoneCall) } : {}) }))) },
  { key: 'pcc.missed', label: 'Sessions marked missed', what: 'Session marked missed', run: async (c) => (await CareSession.find({ missedAt: within(c), missedByName: c.user.name }).select('patientName patientCode code targetDate missedAt missedReason').lean())
    .map((s) => item(s.missedAt, sessionName(s), join(s.code, s.missedReason), kindOf(s.code), { due: s.targetDate, href: sessionHref(s) })) },
  { key: 'pcc.history', label: 'Patient histories taken (OPD)', what: 'Patient history taken', run: (c) => visitStep(c, 'historyTaken', { start: 'historyStarted', before: 'released', cameWhat: 'Patient sent' }) },
  { key: 'pcc.finalCheck', label: 'Medicine final checks', what: 'Medicine final check', run: async (c) => [
    ...(await jobSteps(c, ['final'])).map((x) => jobItem(x, 'passed')),
    ...(await jobEvents(c, /^Final verification hold/)).map((e) => ({ ...e, tag: 'sent back (hold)' })),
  ] },
  { key: 'pcc.explanations', label: 'Medicine explained to parents', what: 'Medicine explained', run: (c) => patientSteps(c, 'stages.transit.explanationCompletedAt', (s) => [{ at: s.transit?.explanationCompletedAt, byName: s.transit?.explanationCompletedByName, tag: s.transit?.explanationMode, detail: s.transit?.explanationNote, due: s.transit?.explanationScheduledAt || null, came: s.transit?.assignedAt, cameWhat: by('Patient given to the PCC', s.transit?.assignedByName) }]) },
  { key: 'pcc.started', label: 'Treatment start dates set', what: 'Treatment start date set', run: (c) => patientSteps(c, 'stages.transit.medicineStartSetAt', (s) => [{ at: s.transit?.medicineStartSetAt, byName: s.transit?.medicineStartSetByName, detail: join(s.transit?.medicineStartDate ? `starts ${dayWords(dayOf(s.transit.medicineStartDate))}` : '', s.transit?.medicineStartNote), came: s.transit?.explanationCompletedAt, cameWhat: by('Medicine explained', s.transit?.explanationCompletedByName) }]) },
  ...Q.doctorQueries({ item, within, inside, sameId, sameName }),
  { key: 'pcc.nextPhase', label: 'Next-phase calls', what: 'Next-phase call', run: async (c) => (await NextPhasePlan.find({ calls: { $elemMatch: { at: within(c), byName: c.user.name } } }).select('patient patientName patientCode phase calls').lean())
    .flatMap((p) => (p.calls || []).filter((call) => inside(c, call.at) && sameName(c, call.byName)).map((call) => item(call.at, patientLabel(p), join(`phase ${p.phase} is ending`, call.note), words(call.outcome), { took: call.minutes ? call.minutes * 60 : null, href: p.patient ? `/admin/patients/${p.patient}` : '' }))) },
];

// Calls made or received on the person's staff phone (the call app), with how long they lasted. The app knows its own
// user name, so it is matched with the person's name; when no phone has that name the line does not apply (not "0").
const PHONE = { key: 'phone.calls', label: 'Calls on the staff phone', what: 'Phone call', run: async (c) => {
  const name = new RegExp(`^${String(c.user.name || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  if (!await PhoneCallDevice.exists({ userName: name })) return null;
  return (await PhoneCall.find({ userName: name, startedAt: within(c) }).select('direction durationSec startedAt matches phoneNumber').lean())
    .map((call) => item(call.startedAt, call.matches?.[0]?.name || call.phoneNumber || 'Number not known', join(call.matches?.[0]?.code, call.matches?.[0]?.label), call.durationSec ? call.direction : 'not connected', { took: call.durationSec || null, phone: String(call._id) }));
} };

// Enquiries (the page every team has): raised, given to the person, solved and closed.
const ENQUIRIES = Q.enquiries({ item, within, inside, sameId });
const METRICS = {
  [ROLES.SALES_TEAM]: [...SALES, ...ENQUIRIES, PHONE],
  [ROLES.RECEPTIONIST]: [...RECEPTION, ...ENQUIRIES, PHONE],
  [ROLES.POST_COUNSELOR]: [...POST_COUNSELLOR, ...ENQUIRIES, PHONE],
  [ROLES.IN_TRANSIT]: [...IN_TRANSIT, ...ENQUIRIES, PHONE],
  [ROLES.MEDICINE_DEPARTMENT]: [...MEDICINE, ...ENQUIRIES],
  [ROLES.ASSISTANT_DOCTOR]: [...PCC, ...ENQUIRIES, PHONE],
};
// The roles that work a daily list and send a daily report.
const REPORTING_ROLES = Object.keys(METRICS);
// Lines that are calls, for the "calls" headline.
const CALL_KEYS = ['sales.calls', 'rec.calls', 'it.calls', 'pcc.calls', 'pcc.nextPhase', 'pc.followUps'];

module.exports = { METRICS, REPORTING_ROLES, CALL_KEYS, STAGE_LABEL, PATIENT_NAME_FIELD, apptName, patientLabel, secondsBetween, kindOf };
