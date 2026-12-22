// The measure library: everything the CRM can count by itself for a person in a month. A KPI of a role card that is
// "counted by the CRM" names one of these; the people who run the cards (Admin, Manager, HR) pick from this list on the
// screen, and add KPIs that are entered by hand for anything that is not here.
//
// One measure is { key, roles, kra, label, how, unit, better, read(facts), scored?, off? }:
//   roles    the roles it can be put on
//   kra      the KRA it sits under on the first card of a role (the card can be changed afterwards)
//   read     facts -> { value } for a number | { num, den } for a share | null when the CRM could not read it
//   scored   false: a counter that is only shown (flags, attendance): it is not scored unless somebody switches that on
//   off      not on the first card; it waits in the list to be added
// `facts` is what facts.js read for the person and the month: the lines of the daily report (the same records the daily
// report shows, so the numbers always agree) and a few counts of work that was due.
// No target is written here: a target is set on the screen, by the people who own it.
const { ROLES } = require('../constants/roles');
const { REPORTING_ROLES: DAILY_REPORTERS } = require('../daily/metrics');
const { dayOf } = require('../daily/time');
const { START_DAY } = require('./start');

const R = ROLES;
// The roles that can have a role card: the people of Operation (asked 2026-12-21: "avi operation m jitne log hain unke
// kra and kpi ... sales ki avi nhi banani hain"). The Admin has none. Sales and HR get theirs later: add the role here
// and its measures below (or in the system's own folder).
const CARD_ROLES = [R.RECEPTIONIST, R.POST_COUNSELOR, R.IN_TRANSIT, R.MEDICINE_DEPARTMENT, R.ASSISTANT_DOCTOR, R.MANAGER, R.DOCTOR, R.DIGITAL_MARKETING];
// The teams of Operation that send a daily report.
const REPORTING_ROLES = DAILY_REPORTERS.filter((role) => CARD_ROLES.includes(role));
const TASK_ROLES = [...REPORTING_ROLES, R.MANAGER];

// ---- readers of the facts ----
const rows = (f, key) => f.lines?.[key] || null;
const n = (f, key, test) => { const list = rows(f, key); return list ? (test ? list.filter(test).length : list.length) : null; };
const div = (num, den) => (num === null || num === undefined || den === null || den === undefined ? null : { num, den });
const of = (part, num, den) => (part ? div(part[num], part[den]) : null);
const tag = (...tags) => (r) => tags.includes(r.tag);
const dueDay = (r) => (/^\d{4}-\d{2}-\d{2}$/.test(String(r.due || '')) ? r.due : dayOf(r.due));
// A record with a planned day. Work that was already planned for a day before the counting started is left out of
// "done on its day": it still counts as work done, never as late (asked 2026-12-21).
const hasPlan = (r) => Boolean(r.due && r.at) && dueDay(r) >= START_DAY;
const onDay = (r) => hasPlan(r) && dayOf(r.at) <= dueDay(r);

const count = (key, roles, kra, label, how, pick, extra = {}) => ({ key, roles, kra, label, how, unit: 'number', better: 'high', read: (f) => { const v = pick(f); return v === null || v === undefined ? null : { value: v }; }, ...extra });
const share = (key, roles, kra, label, how, pick, extra = {}) => ({ key, roles, kra, label, how, unit: 'percent', better: 'high', read: (f) => pick(f) || null, ...extra });
const shown = { scored: false };

const RECEPTION = [R.RECEPTIONIST]; const POST = [R.POST_COUNSELOR]; const TRANSIT = [R.IN_TRANSIT]; const MEDICINE = [R.MEDICINE_DEPARTMENT]; const PCC = [R.ASSISTANT_DOCTOR]; const MANAGER = [R.MANAGER];
const sessions = (kind) => (f) => (f.sessions ? of(f.sessions[kind], 'done', 'due') : null);

const MEASURES = [
  // ---- Reception ----
  count('rec.calls', RECEPTION, 'Confirmation and arrival', 'Confirmation calls', 'Confirmation calls this person logged on an appointment (every try).', (f) => n(f, 'rec.calls')),
  count('rec.accepted', RECEPTION, 'Confirmation and arrival', 'Appointments accepted from Sales', 'Appointments of the Sales sheet this person accepted.', (f) => n(f, 'rec.accepted')),
  count('rec.direct', RECEPTION, 'Confirmation and arrival', 'Direct appointments added', 'Walk-in and phone appointments this person added.', (f) => n(f, 'rec.direct'), shown),
  count('rec.arrivals', RECEPTION, 'Confirmation and arrival', 'Arrivals marked', 'Patients this person marked arrived (or online consultation).', (f) => n(f, 'rec.arrivals')),
  share('rec.registered', RECEPTION, 'Registration and fees', 'Registrations sent, of arrivals', 'Registrations this person sent ÷ arrivals this person marked.', (f) => div(n(f, 'rec.registrations'), n(f, 'rec.arrivals'))),
  count('rec.receipts', RECEPTION, 'Registration and fees', 'Consultation fees recorded', 'Consultation fee receipts this person made (cancelled ones left out).', (f) => n(f, 'rec.receipts', (r) => r.tag !== 'cancelled')),
  count('rec.receiptsCancelled', RECEPTION, 'Registration and fees', 'Receipts cancelled', 'Consultation fee receipts of this person that were cancelled.', (f) => n(f, 'rec.receipts', tag('cancelled')), { better: 'low', ...shown }),
  count('rec.recordRoom', RECEPTION, 'Record Room', 'Files uploaded to the Record Room', 'Files this person uploaded to the Record Room.', (f) => n(f, 'rec.recordRoom')),
  count('rec.registers', RECEPTION, 'Registers and desk', 'Visitor and courier entries', 'Entries this person made in the Visitor Register and the courier registers.', (f) => n(f, 'rec.registers'), shown),
  count('rec.checklist', RECEPTION, 'Registers and desk', 'Reception checklist items done', 'Items of the Reception Checklist this person ticked done.', (f) => (f.checklist ? f.checklist.done : null)),
  count('rec.checklistNotOk', RECEPTION, 'Registers and desk', 'Checklist items marked "not ok"', 'Checklist items the Admin or the Doctor marked "not ok" in their review.', (f) => (f.checklist ? f.checklist.notOk : null), { better: 'low', ...shown }),

  // ---- Post Counsellor ----
  count('pc.sessions', POST, 'Post-counselling session', 'Post-counselling sessions completed', 'Sessions this person completed (start and end marked).', (f) => n(f, 'pc.sessions')),
  share('pc.records', POST, 'Post-counselling session', 'Records saved, of sessions', 'Post-counselling records saved ÷ sessions completed.', (f) => div(n(f, 'pc.records'), n(f, 'pc.sessions'))),
  share('pc.decisions', POST, 'Decision recorded', 'Decisions recorded, of sessions', 'Decisions (bought / not bought) recorded ÷ sessions completed.', (f) => div(n(f, 'pc.outcomes'), n(f, 'pc.sessions'))),
  share('pc.bought', POST, 'Decision recorded', 'Bought the treatment, of decisions', 'Decisions "treatment bought" ÷ all decisions this person recorded. Bought is not a final sale until the payment is verified.', (f) => div(n(f, 'pc.outcomes', tag('treatment bought')), n(f, 'pc.outcomes'))),
  count('pc.pos', POST, 'Purchase order', 'Purchase orders made', 'Purchase orders this person made.', (f) => n(f, 'pc.pos')),
  share('pc.digitalSigned', POST, 'Purchase order', 'Digital POs signed, of links sent', 'Digital PO links this person sent in the month that the parent has signed ÷ links sent.', (f) => of(f.digital, 'signed', 'sent')),
  count('pc.followUps', POST, 'Pending follow-up', 'Not-bought follow-ups done', 'Follow-ups of "package not bought" patients this person completed.', (f) => n(f, 'pc.followUps')),
  share('pc.followUpsOnDay', POST, 'Pending follow-up', 'Follow-ups done on the planned day', 'Of the follow-ups done: how many were done on or before the day they were planned for.', (f) => div(n(f, 'pc.followUps', onDay), n(f, 'pc.followUps', hasPlan))),

  // ---- In Transit ----
  count('it.payVerified', TRANSIT, 'PO and payment check', 'Payments verified', 'Payments this person verified.', (f) => n(f, 'it.payVerified')),
  count('it.poDetails', TRANSIT, 'PO and payment check', 'PO details verified', 'Purchase orders whose details this person verified.', (f) => n(f, 'it.poDetails')),
  count('it.poPayment', TRANSIT, 'PO and payment check', 'PO payments verified', 'Purchase orders whose payment this person verified.', (f) => n(f, 'it.poPayment')),
  count('it.poRejected', TRANSIT, 'PO and payment check', 'POs sent back with a reason', 'Purchase orders this person sent back. Finding a wrong PO is not a minus for In Transit.', (f) => n(f, 'it.poRejected'), shown),
  count('it.medicineRequested', TRANSIT, 'Medicine request', 'Medicine requests sent', 'Medicine requests this person sent to the Medicine Department.', (f) => n(f, 'it.medicineRequested')),
  count('it.calls', TRANSIT, 'Patient scheduling', 'Calls to patients', 'Calls to patients this person logged (every try).', (f) => n(f, 'it.calls')),
  share('it.callsOnDay', TRANSIT, 'Patient scheduling', 'Planned calls made on their day', 'Of the calls that had a planned day: how many were made on or before that day.', (f) => div(n(f, 'it.calls', onDay), n(f, 'it.calls', hasPlan))),
  count('it.scheduled', TRANSIT, 'Patient scheduling', 'Deliveries planned (pickup / courier)', 'Orders for which this person set the pickup or the courier.', (f) => n(f, 'it.scheduled')),
  count('it.releaseAsked', TRANSIT, 'Pickup, courier and delivery', 'Medicine releases asked', 'Medicine releases this person asked for.', (f) => n(f, 'it.releaseAsked'), shown),
  count('it.dispatched', TRANSIT, 'Pickup, courier and delivery', 'Medicines dispatched / handed over', 'Medicines this person dispatched or handed over.', (f) => n(f, 'it.dispatched')),
  count('it.delivered', TRANSIT, 'Pickup, courier and delivery', 'Deliveries confirmed', 'Deliveries this person confirmed.', (f) => n(f, 'it.delivered')),
  share('it.proof', TRANSIT, 'Pickup, courier and delivery', 'Deliveries with a proof photo', 'Deliveries confirmed with a proof photo ÷ deliveries confirmed.', (f) => div(n(f, 'it.delivered', tag('with proof photo')), n(f, 'it.delivered'))),
  count('it.pccAssigned', TRANSIT, 'PCC handover', 'Patients given to a PCC', 'Patients this person gave to a PCC.', (f) => n(f, 'it.pccAssigned')),

  // ---- Medicine Department ----
  count('md.steps', MEDICINE, 'Preparation and packing', 'Medicine steps done', 'Steps of the Fulfilment Queue this person completed.', (f) => n(f, 'md.steps')),
  count('md.released', MEDICINE, 'Handover', 'Medicines released to In Transit', 'Orders this person released to In Transit.', (f) => n(f, 'md.released')),
  share('md.releasedOnTime', MEDICINE, 'Handover', 'Released on or before the "ready by" date', 'Of the orders this person released that had a "ready by" date: how many were released on or before it.', (f) => of(f.jobs, 'onTime', 'withDate')),
  share('md.finalFirstPass', MEDICINE, 'Quality', 'Passed the final check without a hold', 'Of the orders this person prepared or packed that reached the final check in the month: how many were never put on hold there.', (f) => of(f.jobs, 'firstPass', 'checked')),
  count('md.returned', MEDICINE, 'Handover', 'Requests sent back to In Transit', 'Medicine requests this person sent back with a reason.', (f) => n(f, 'md.returned'), shown),
  count('md.stock', MEDICINE, 'Stock kept right', 'Stock entries made', 'Stock entries (in, out, corrections) this person made.', (f) => n(f, 'md.stock'), shown),
  count('md.opd', MEDICINE, 'OPD help', 'OPD start / complete marked', 'OPD starts and completes this person marked.', (f) => n(f, 'md.opd'), shown),

  // ---- PCC ----
  share('pcc.sessionsDone', PCC, 'Scheduled care', 'Care sessions done, of sessions due', 'Every session of this person\'s patients that was due in the month (up to yesterday): how many are done.', sessions('all')),
  share('pcc.onDay', PCC, 'Scheduled care', 'Care sessions done on their due day', 'Sessions done on or before their due day ÷ sessions due.', (f) => (f.sessions ? of(f.sessions.all, 'onDay', 'due') : null)),
  share('pcc.fu', PCC, 'Scheduled care', 'Follow-ups done, of due', 'Follow-ups (day 20, 50, 80 ...) done ÷ due.', sessions('FU')),
  share('pcc.fs', PCC, 'Scheduled care', 'Family sessions done, of due', 'Family sessions done ÷ due.', sessions('FS')),
  share('pcc.dt', PCC, 'Scheduled care', 'Progress trackers done, of due', 'Progress trackers done ÷ due.', sessions('DT')),
  share('pcc.fcf', PCC, 'Treatment start and foundation week', 'Foundation week sessions done, of due', 'Foundation week sessions (day 1 to 7) done ÷ due.', sessions('FCF')),
  share('pcc.missed', PCC, 'Scheduled care', 'Sessions missed, of due', 'Sessions marked missed ÷ sessions due.', (f) => (f.sessions ? of(f.sessions.all, 'missed', 'due') : null), { better: 'low', ...shown }),
  count('pcc.explanations', PCC, 'Treatment start and foundation week', 'Medicine explained to parents', 'Medicine explanations this person completed.', (f) => n(f, 'pcc.explanations')),
  count('pcc.started', PCC, 'Treatment start and foundation week', 'Treatment start dates set', 'Treatment start dates this person set.', (f) => n(f, 'pcc.started')),
  count('pcc.calls', PCC, 'Scheduled care', 'Calls to parents', 'Calls to parents this person logged (every try).', (f) => n(f, 'pcc.calls'), shown),
  share('pcc.connected', PCC, 'Scheduled care', 'Calls that connected', 'Calls to parents that connected ÷ calls made.', (f) => div(n(f, 'pcc.calls', tag('connected')), n(f, 'pcc.calls')), { off: true }),
  count('pcc.queries', PCC, 'Parent support and queries', 'Queries raised to the doctor', 'Patient queries this person raised to the doctor.', (f) => n(f, 'pcc.queries'), shown),
  count('pcc.answers', PCC, 'Parent support and queries', 'Doctor answers given to parents', 'Doctor answers this person passed on to the parent.', (f) => n(f, 'pcc.answers')),
  count('pcc.queryClosed', PCC, 'Parent support and queries', 'Queries closed', 'Patient queries this person closed.', (f) => n(f, 'pcc.queryClosed')),
  count('pcc.nextPhase', PCC, 'Next phase', 'Next-phase calls', 'Next-phase calls this person logged.', (f) => n(f, 'pcc.nextPhase')),
  count('pcc.history', PCC, 'OPD history and assessment', 'Patient histories taken (OPD)', 'Patient histories this person took on the OPD sheet.', (f) => n(f, 'pcc.history')),
  count('pcc.finalCheck', PCC, 'Medicine final check', 'Medicine final checks done', 'Final checks of medicine this person did (passed or put on hold). Finding an error is good work, not a minus.', (f) => n(f, 'pcc.finalCheck'), shown),

  // ---- Manager ---- (not the team's raw output: the Manager's own checking and follow-up)
  share('mgr.teamReports', MANAGER, 'Report completeness', 'Team reports sent, of reports expected', 'End-of-day reports the teams sent ÷ reports expected (leave and closed days are not expected).', (f) => of(f.manager, 'teamSent', 'teamExpected')),
  share('mgr.reportsChecked', MANAGER, 'Timely verification', 'Daily reports checked, of reports sent', 'End-of-day reports of the month that were verified or sent back ÷ reports sent.', (f) => of(f.manager, 'reportsChecked', 'reportsSent')),
  share('mgr.tasksChecked', MANAGER, 'Timely verification', 'Tasks checked, of tasks done', 'Of the tasks this person gave that were marked done in the month: how many were verified or sent back.', (f) => of(f.manager, 'tasksChecked', 'tasksDone')),
  share('mgr.flagsDecided', MANAGER, 'Exception resolution', 'Red Flags decided, of raised', 'Red Flags of the month that were decided (confirmed or not confirmed) ÷ Red Flags raised.', (f) => of(f.manager, 'flagsDecided', 'flagsRaised')),
  count('mgr.greenGiven', MANAGER, 'Exception resolution', 'Green Flags given', 'Green Flags this person gave.', (f) => (f.manager ? f.manager.greenGiven : null), shown),

  // ---- Everyone ----
  share('all.tasksOnTime', TASK_ROLES, 'Tasks and daily report', 'Given tasks done before the deadline', 'Of the tasks given to this person that were due in the month: how many were done before their deadline.', (f) => of(f.tasks, 'onTime', 'due')),
  share('all.tasksDone', TASK_ROLES, 'Tasks and daily report', 'Given tasks done', 'Tasks done ÷ tasks that were due in the month.', (f) => of(f.tasks, 'done', 'due'), { off: true }),
  share('all.tasksFirstPass', TASK_ROLES, 'Tasks and daily report', 'Tasks accepted at the first check', 'Tasks verified without being sent back ÷ tasks checked.', (f) => of(f.tasks, 'firstPass', 'checked')),
  share('all.reportsOnTime', REPORTING_ROLES, 'Tasks and daily report', 'Daily report sent on time', 'End-of-day reports sent on time ÷ working days (leave and closed days are not counted).', (f) => of(f.reports, 'onTime', 'expected')),
  share('all.reportsFirstPass', REPORTING_ROLES, 'Tasks and daily report', 'Daily reports accepted at the first check', 'Reports that were never sent back ÷ reports checked. A report waiting for its check is not counted.', (f) => of(f.reports, 'firstPass', 'checked')),
  share('all.routine', REPORTING_ROLES, 'Tasks and daily report', 'Daily checklist done', 'Routine items ticked ÷ routine items of the days (from the kept reports).', (f) => of(f.routine, 'done', 'total')),
  count('all.enquiriesSolved', REPORTING_ROLES, 'Tasks and daily report', 'Enquiries solved', 'Enquiries this person solved.', (f) => n(f, 'enq.work', (r) => r.what === 'Enquiry solved'), shown),
  count('all.phoneCalls', REPORTING_ROLES, 'Tasks and daily report', 'Calls on the staff phone', 'Calls made or received on this person\'s staff phone (only where the phone is connected to the CRM).', (f) => n(f, 'phone.calls'), { ...shown, off: true }),
  count('all.redFlags', TASK_ROLES, 'Quality', 'Red Flags (confirmed)', 'Red Flags against this person that were confirmed. A counter: it does not cut the score by itself.', (f) => (f.flags ? f.flags.red : null), { better: 'low', ...shown }),
  count('all.greenFlags', TASK_ROLES, 'Quality', 'Green Flags', 'Green Flags this person got.', (f) => (f.flags ? f.flags.green : null), shown),
  count('all.present', CARD_ROLES, 'Attendance', 'Days present', 'Days marked Present, Short leave or Half day in the HR attendance register.', (f) => (f.attendance ? f.attendance.present : null), shown),
  count('all.absent', CARD_ROLES, 'Attendance', 'Days absent', 'Days marked Absent in the HR attendance register.', (f) => (f.attendance ? f.attendance.absent : null), { better: 'low', ...shown }),
  count('all.shortHalf', CARD_ROLES, 'Attendance', 'Short leaves and half days', 'Days marked Short leave or Half day in the HR attendance register.', (f) => (f.attendance ? f.attendance.short + f.attendance.half : null), { better: 'low', ...shown }),
];

const BY_KEY = new Map(MEASURES.map((m) => [m.key, m]));
const measuresOf = (role) => MEASURES.filter((m) => m.roles.includes(role));
const libraryOf = (role) => new Map(measuresOf(role).map((m) => [m.key, m]));
// What the screen shows of a measure.
const measureView = (m) => ({ key: m.key, label: m.label, how: m.how, unit: m.unit, better: m.better, kra: m.kra, scored: m.scored !== false });

// The first card of a role, before anybody changed it: the role's measures under their KRAs, no target anywhere.
// Its ids are fixed (not random), so the card reads the same until it is saved for the first time.
const defaultCard = (role) => {
  const kras = [];
  for (const m of measuresOf(role).filter((x) => !x.off)) {
    let kra = kras.find((k) => k.name === m.kra);
    if (!kra) { kra = { id: `kra-${kras.length + 1}`, name: m.kra, weight: 1, kpis: [] }; kras.push(kra); }
    kra.kpis.push({ id: m.key, name: m.label, how: m.how, source: 'auto', measure: m.key, unit: m.unit, better: m.better, target: null, weight: 1, scored: m.scored !== false, active: true });
  }
  return kras;
};

module.exports = { MEASURES, BY_KEY, CARD_ROLES, TASK_ROLES, measuresOf, libraryOf, measureView, defaultCard };
