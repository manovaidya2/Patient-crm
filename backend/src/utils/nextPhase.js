// "Ready for Next Phase" rules (pure, tested in nextPhase.test.js). A phase on the Care Schedule shows from 10 days
// before its medicine runs out (the latest supply's start date + its days: 1 month, 6 months ...), or as soon as all
// its sessions are closed. Not when the patient already has a later phase with a purchase order.
const C = require('./careSchedule');
const { SALES_FIELDS } = require('./fixedColumns');

const WINDOW_DAYS = 10;
const READINESS_LABEL = { ready: 'Ready for next phase', later: 'Not yet — wants more time', doctor_review: 'Needs doctor review first', not_continuing: 'Not continuing' };
const OUTCOME_LABEL = { connected: 'Picked up — talked', not_connected: 'Not connected', busy: 'Busy — call later', switched_off: 'Switched off', wrong_number: 'Wrong number', callback: 'Asked to call back' };
const MODES = ['Clinic Visit', 'Online'];

// The day the phase's medicine runs out: the latest of each supply's start date + its days ('' with no supply).
const phaseEndOf = (plan) => (plan?.parts || [])
  .filter((p) => C.validDay(p.startDate) && Number(p.days) > 0)
  .map((p) => C.addDays(p.startDate, Number(p.days)))
  .sort().pop() || '';
const dueFromOf = (end) => (end ? C.addDays(end, -WINDOW_DAYS) : '');
// Shown: from 10 days before the end, or once every session of the phase is closed.
const isDue = ({ end, today, total = 0, open = 0 }) => Boolean(end) && (today >= dueFromOf(end) || (total > 0 && open === 0));
// The patient bought a later phase already (it has its purchase order): this phase has moved on.
const movedOn = (patient, phase) => (patient?.stages || []).some((s) => s.number > phase && String(s.purchaseOrder || '').trim());

// The phase to look at for a patient: the latest one on the Care Schedule.
const latestPlanPhase = (patient) => (patient?.stages || []).filter((s) => s.carePlan?.parts?.length).sort((a, b) => b.number - a.number)[0] || null;

// Where it stands on the page: closed (not continuing), booked (an appointment that is still there) or due.
const stateOf = (plan, live) => {
  if (plan?.readiness?.status === 'not_continuing') return 'closed';
  if (plan?.appointment?.entry && live && !live.removed) return 'booked';
  return 'due';
};

// The appointment's sales details for Appointment Management: an existing patient (their Patient ID, so Reception's
// registration puts the purchase into their next phase), filled from their last appointment and their patient record.
const FIELD = Object.fromEntries(SALES_FIELDS.map((f) => [f.label, f.id]));
const CATEGORY = { autism_adhd: 'Autism + ADHD', mental_health: 'Mental Health', other: 'Other' };
const salesValuesFor = ({ patient, previous = {}, time = '', mode = '', note = '', byName = '', phase }) => {
  const values = { ...previous };
  const put = (label, value) => { if (FIELD[label] && String(value ?? '').trim()) values[FIELD[label]] = String(value).trim(); };
  put('Patient Type', 'Existing');
  put('Old Patient ID', patient.patientCode);
  put('Patient Name', patient.patientName);
  put('Age', patient.age);
  put('Guardian/Parent Name', patient.guardianName || patient.relativeName);
  put('Primary Mobile', patient.number);
  put('Alternate Mobile', patient.alternateNumber);
  if (!values[FIELD['Case Category']]) put('Case Category', CATEGORY[patient.category] || 'Other');
  if (!values[FIELD['Lead Type']]) put('Lead Type', patient.centerId || patient.centerName ? 'B2B' : 'B2C');
  put('Center Id', patient.centerId);
  put('Center Name', patient.centerName);
  put('Mode', MODES.includes(mode) ? mode : '');
  values[FIELD['Appointment Time Told Them']] = /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : '';
  values[FIELD['Confirmation Notes']] = `Next phase (after Phase ${phase}) booked by ${byName}${note ? `: ${note}` : ''}`.slice(0, 500);
  // Last time's call-confirmation answers belong to that appointment.
  ['Calls Confirmation Date', 'Call Confirmation Time', 'Status of confirmation', 'Clinic location Sent'].forEach((label) => { delete values[FIELD[label]]; });
  return values;
};

module.exports = { WINDOW_DAYS, READINESS_LABEL, OUTCOME_LABEL, MODES, phaseEndOf, dueFromOf, isDue, movedOn, latestPlanPhase, stateOf, salesValuesFor, FIELD };
