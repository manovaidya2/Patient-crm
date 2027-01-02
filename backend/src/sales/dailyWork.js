// What the daily work report knows of the Sales team's work. The report (src/daily) is one for every team; the lines of
// the Sales team, the routine work suggested for it, and the count of its bookings belong to Sales, so a new rule for
// Sales is made here. Operation takes them through ../sales/forOperation.js.
const SalesAppointment = require('./sheet/models/SalesAppointment');

// The Sales team's lines of the daily report: what a Sales person did in the period, read from the Sales sheet's rows.
// Daily hands in its own readers (how a record is shaped, the period, the appointment's name), so a Sales line looks
// and counts like every other line. One line is { key, label, what, group, live?, run(ctx) -> [record] } (src/daily/metrics.js).
const salesReportLines = ({ item, within, apptName, join, words, by, dayWords, visitOn, appointmentCalls }) => [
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
// The lines above that are phone calls, for the report's "calls" headline.
const SALES_CALL_LINES = ['sales.calls'];

// Routine work outside the CRM that the Admin / Manager can add to a Sales person's daily list with one click.
const tick = (label, hint = '') => ({ label, hint, kind: 'tick' });
const count = (label, hint = '') => ({ label, hint, kind: 'count' });
const SALES_ROUTINE = [
  count('Leads called today (outside the CRM)', 'Calls made from your phone that are not on an appointment'),
  count('WhatsApp follow-ups sent'),
  tick('Tomorrow\'s appointments checked'),
];

// Appointments booked on the Sales sheet in a period (the first step of the business overview).
const countSalesBookings = (range) => SalesAppointment.countDocuments({ createdAt: range });

module.exports = { salesReportLines, SALES_CALL_LINES, SALES_ROUTINE, countSalesBookings };
