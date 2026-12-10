// The starting libraries of the ops module, from the sample HR system: the HR team's recurring tasks (the v6 daily
// duty list for the HR role, the HR Manager's tasks for the HR Admin), the floor-round areas and the KRAs / KPIs of
// both levels. They are copied into the database the first time they are needed (never by a script) and are then
// edited from the pages. `key` keeps a seeded row from being copied twice.

// Proof types asked when a task is ticked. 'system' tasks tick themselves.
const PROOF_TYPES = {
  none: { name: 'Tick only', tag: '' },
  number: { name: 'Number', tag: 'Needs number', prompt: 'How many? (for example calls made, profiles screened)' },
  link: { name: 'Link', tag: 'Needs link', prompt: 'Link to the post, page, ad or file' },
  note: { name: 'Short note', tag: 'Needs short note', prompt: 'What exactly did you do? (at least 20 characters)' },
  keywords: { name: 'Keywords or list', tag: 'Needs keywords or list', prompt: 'List what you worked on, separated by commas (at least 3)' },
  file: { name: 'Photo or file', tag: 'Needs photo or file', prompt: 'Upload a photo or file that shows the work' },
};

// Auto checks: the task ticks itself when the system sees the work done.
const AUTO_CHECKS = {
  calls: 'Candidate calls logged today reach the daily target',
  fu: 'No candidate follow-up is overdue',
  att: "Today's attendance register is marked",
  eod: "Today's end-of-day report is submitted",
  leave: 'No leave request is waiting',
  rounds: 'Floor rounds: at least 90% of today\'s slots done',
  pings: "All of today's surprise doctor checks answered",
};

const MORNING = 'Morning 10:00 to 11:00';
const ALL_DAY = 'All day';
const EVENING = 'Evening 18:00 to 19:00';
const d = (key, group, proof, text, auto = '') => ({ key, freq: 'd', group, proof: auto ? 'none' : proof, auto, text, forLevel: 'staff' });

// The HR role (HR Executive in the sample): the daily duty list, then what is left of its recurring tasks.
const STAFF_TASKS = [
  d('hd0', MORNING, 'note', "Open last evening's pending register. Send anything patient-related to the doctor first, then line up medicine delivery, follow-ups and the rest by priority."),
  d('hd1', MORNING, 'note', 'Against every pending item write the owner, today\'s deadline and current status. Do not close anything on a verbal "it will be done".'),
  d('hd2', MORNING, 'note', 'Walk the whole clinic: reception, waiting room, doctor room, both counsellor rooms, back pre-counsellor area, Dr. Pragya\'s cabin. Write the areas with a problem, or "all fine" with the time.'),
  d('hd3', MORNING, 'note', 'Check both bathrooms and the back bathroom, kitchen, store and medicine preparation area: floors, tables, chairs, doors and surfaces clean and tidy.'),
  d('hd4', MORNING, 'note', 'Every dustbin empty with a liner, no dirty utensils in the kitchen, medical waste handled the designated way.'),
  d('hd5', MORNING, 'note', "Check the cleaner's tracker with your own eyes. For any shortfall write the place, the fix time and the recheck time. No tick without the work done."),
  d('hd6', MORNING, 'note', 'Doctor and both counselling rooms ready. Water or tea, power, internet, printer and equipment working. Switch off lights and fans that are not needed.'),
  d('hd7', MORNING, 'none', 'Attendance: who came, actual in-time, who is late, leave or short leave and approval. Keep the leave form ready; take the form for planned leave in advance.', 'att'),
  d('hd8', MORNING, 'number', "Check duty and backup for reception, counsellors, sales and medicine preparation. Enter today's total OPD (online plus offline)."),
  d('hd9', MORNING, 'note', '11:00 morning report to the doctor: present, leave, late and backup; cleanliness gaps; online and offline OPD; urgent patient information; medicine dispatch today and yesterday; pending work and owners; interviews and training; approvals needed. Write the time you gave it.'),
  d('hd10', ALL_DAY, 'none', '30-minute floor round, all day 10:00 to 18:30 (use Floor Rounds & Checks). Busy OPD: the key areas every 15 minutes.', 'rounds'),
  d('hd11', ALL_DAY, 'none', 'Answer every surprise doctor check within 10 minutes.', 'pings'),
  d('hd12', ALL_DAY, 'note', 'Take the reception morning and evening report and checklist. Check appointments, patient entries, waiting, billing and receipts, papers, and that information reached the doctor.'),
  d('hd13', ALL_DAY, 'note', "From both counsellors take yesterday's calls, today's follow-ups, patient IDs and pending work. Morning plan and evening actual result."),
  d('hd14', ALL_DAY, 'number', 'Check the CRM, registers, trackers and patient papers: call result, next action and date, owner filled in? Papers legible with the right patient ID? Enter how many gaps you found.'),
  d('hd15', ALL_DAY, 'note', "Check that the doctor's prescription and instructions are on record and an authorised counsellor explained them to the patient. Anything unclear goes back to the doctor. HR never decides medicine or diet."),
  d('hd16', ALL_DAY, 'note', 'Post-counselling, by patient ID: advance received, medicine made or being made, balance due or paid, pickup or courier, delivery, explanation or follow-up call logged.'),
  d('hd17', ALL_DAY, 'note', 'List who took and who did not take medicine; how many to make today and tomorrow. Fix the next follow-up for no-shows at pickup and for pending payments.'),
  d('hd18', ALL_DAY, 'note', "Medicine is released only after full payment is confirmed (the bill is not the payment). Any exception needs the doctor's written approval."),
  d('hd19', ALL_DAY, 'note', 'Courier: dispatch time, tracking and receipt, delivery and receiver, delivery problems. Check the explanation or follow-up call happened for everyone who received medicine.'),
  d('hd20', ALL_DAY, 'note', 'Medicine preparation area: made today and pending, patient-wise priority, cleanliness, coding and labels, packing, their own checklist. Technical or medicine differences go to the authorised person or the doctor.'),
  d('hd21', ALL_DAY, 'number', 'Sales: take call attempts, connected calls, appointments and next follow-ups from each counsellor. Match new leads, duplicates and CRM entries with call records. Enter the total calls checked.'),
  d('hd22', ALL_DAY, 'none', 'Hiring: calls, interviews, documents, joining and training are on track, and every call is in the Hiring Call Log with actual time, result, interview and next follow-up.', 'calls'),
  d('hd23', EVENING, 'note', 'Collect final checklists and actual results from the cleaner, receptionist, both counsellors, sales and pre-counsellors, post-counselling and medicine preparation. Beside each morning gap write fixed or still pending.'),
  d('hd24', EVENING, 'none', 'Attendance: actual in and out, short leave and leave matched with forms and approval. Never decide absence or salary deduction on a missing entry.', 'att'),
  d('hd25', EVENING, 'number', 'OPD, online and offline: booked, attended, cancelled, no-show and pending, matched with calls, appointments and CRM or register counts. Enter the number of mismatches and write the reason.'),
  d('hd26', EVENING, 'note', "Medicine: made, pending, pickup, courier, delivered, tomorrow's dispatch. Payment pending, explanation or follow-up calls pending, and urgent patient IDs listed separately."),
  d('hd27', EVENING, 'note', 'Water, tea and outside deliveries: quantity, bill or receipt, actual incoming and outgoing payments with mode and reference, bill due dates and payment status.'),
  d('hd28', EVENING, 'note', 'Complaints or behaviour issues: what happened, when, ID, action taken and next resolution. Tell the doctor about any new work, outside contact or decision.'),
  d('hd29', EVENING, 'note', 'Evening review with the doctor, report by 19:00. For each topic: number or result, shortfall, fix, owner and next time. Do not wait until evening for anything urgent.'),
  d('hd30', EVENING, 'note', "Tomorrow's priorities: urgent patient issues first, then today's pending work, then tomorrow's OPD, dispatch and interviews, each with an owner and a time."),
  d('hd31', EVENING, 'note', 'Closing: last patient and staff status, records and documents secure, final look at kitchen, bathrooms, store and medicine area, unneeded lights, fans and equipment off. Hand over keys and lock to the named person and write the actual closing time.'),
  d('hd32', EVENING, 'none', 'Submit your end-of-day report.', 'eod'),
  { key: 'hrt2', freq: 'd', group: 'Hiring', proof: 'note', auto: '', forLevel: 'staff', text: "Send reminders for tomorrow's interviews" },
  { key: 'hrt4', freq: 'd', group: 'Sourcing', proof: 'link', auto: '', forLevel: 'staff', text: 'Refresh or post jobs on at least 2 channels' },
  { key: 'hdw0', freq: 'w', group: 'Weekly duty', proof: 'note', auto: '', forLevel: 'staff', text: 'On the doctor-approved review day: recurring complaints, pending work, hiring, training, attendance corrections and supplies. Write the result in the worksheet the same day.' },
  { key: 'hdw1', freq: 'w', group: 'Weekly duty', proof: 'note', auto: '', forLevel: 'staff', text: 'Supplies running low (water, tea, cleaning material, dustbin liners, stationery, printer paper, packing material) listed in time; get approval before buying; match receipt and quantity received.' },
  { key: 'hrt8', freq: 'w', group: 'Sourcing', proof: 'number', auto: '', forLevel: 'staff', text: 'Update job post costs and applicants' },
  { key: 'hdw2', freq: 'm', group: 'Monthly duty', proof: 'note', auto: '', forLevel: 'staff', text: 'Approved attendance and leave inputs to the doctor before the salary cutoff. Check bills due, renewals and document expiry, and next month\'s duty needs.' },
  { key: 'hdw3', freq: 'm', group: 'Monthly duty', proof: 'note', auto: '', forLevel: 'staff', text: 'Written down with the doctor once: weekly review day, salary cutoff and payment date, approval authority and backup name. Until then keep them as "approval pending". Do not invent dates or rules.' },
  { key: 'hrt9', freq: 'm', group: 'People', proof: 'note', auto: '', forLevel: 'staff', text: 'Attendance and leave summary for payroll' },
];

// The HR Admin (HR Manager in the sample).
const a = (key, freq, group, proof, text, auto = '') => ({ key, freq, group, proof: auto ? 'none' : proof, auto, text, forLevel: 'admin' });
const ADMIN_TASKS = [
  a('hm0', 'd', 'Management', 'note', 'Clear the HR inbox on the HR Dashboard: no overdue items'),
  a('hm1', 'd', 'People', 'none', 'Decide all pending leave requests', 'leave'),
  a('hm2', 'd', 'Management', 'number', "Review the HR team's calls and follow-ups"),
  a('hm3', 'w', 'Management', 'note', 'Weekly hiring review: funnel, time to hire, channel cost'),
  a('hm4', 'w', 'Integrity', 'number', 'Spot-check ticked tasks in Task Verification'),
  a('hm5', 'w', 'People', 'note', 'TRP and probation decisions up to date'),
  a('hm6', 'm', 'Payroll', 'note', 'Run payroll, verify and send for approval'),
  a('hm7', 'm', 'People', 'note', 'Attrition and exit interview review'),
  a('hm8', 'm', 'Culture', 'note', 'Pulse survey and culture review'),
];

const TASK_LIBRARY = [...STAFF_TASKS, ...ADMIN_TASKS].map((task, order) => ({ ...task, order }));

// The 11 floor-round areas.
const ROUND_AREAS = [
  'Reception and waiting room', "Doctor room and Dr. Pragya's cabin", 'Counsellor room 1', 'Counsellor room 2', 'Pre-counsellor and sales area',
  'Bathrooms (front and back)', 'Kitchen and store', 'Medicine preparation area', 'Water, tea, power, internet, printer',
  'Lights and fans (unused ones off)', 'Staff on duty as per roster',
];

// KPI sources the scorecard can read by itself. `external`: read from another module (see scoring.js).
const KPI_SOURCES = {
  chk: { name: 'Checklist completion (own)', kind: 'avg', dir: 'up', unit: '%' },
  team_chk: { name: 'Team checklist completion', kind: 'avg', dir: 'up', unit: '%' },
  eod_rate: { name: 'End-of-day reports submitted', kind: 'avg', dir: 'up', unit: '%' },
  verify_pass: { name: 'Spot-checked tasks that passed', kind: 'avg', dir: 'up', unit: '%' },
  h_rounds: { name: 'Floor rounds completed (30-minute)', kind: 'avg', dir: 'up', unit: '%' },
  h_ping: { name: 'Surprise checks answered on time', kind: 'avg', dir: 'up', unit: '%' },
  h_calls: { name: 'Candidate calls logged (own)', kind: 'sum', dir: 'up', unit: 'calls' },
  h_fu: { name: 'Candidate follow-ups up to date', kind: 'avg', dir: 'up', unit: '%' },
  h_pre: { name: 'Pre-interview form before Round 1', kind: 'avg', dir: 'up', unit: '%' },
  h_tth: { name: 'Time to hire', kind: 'avg', dir: 'down', unit: 'days' },
  h_offer: { name: 'Offer acceptance', kind: 'avg', dir: 'up', unit: '%' },
  h_sched: { name: 'Interviews scheduled', kind: 'sum', dir: 'up', unit: 'interviews', external: 'interviews' },
  h_ivdone: { name: 'Interviews with a completed scorecard', kind: 'avg', dir: 'up', unit: '%', external: 'interviews' },
  h_trp: { name: 'TRP selection rate', kind: 'avg', dir: 'up', unit: '%', external: 'joining' },
  h_att: { name: 'Attendance register marked', kind: 'avg', dir: 'up', unit: '%', external: 'attendance' },
  h_pay: { name: 'Payroll approved on time', kind: 'avg', dir: 'up', unit: '%', external: 'attendance' },
  h_grv: { name: 'Grievances closed within SLA', kind: 'avg', dir: 'up', unit: '%', external: 'policy' },
  h_ack: { name: 'Policy acknowledgements', kind: 'avg', dir: 'up', unit: '%', external: 'policy' },
};

// KRAs and KPIs: [kra key, level, name, weight, [[kpi key, source, name, kind, dir, target, per, unit, weight]]].
const k = (key, source, name, kind, dir, target, per, unit, weight) => ({ key, source, name, kind, dir, target, per, unit, weight });
const KRA_LIBRARY = [
  { key: 'ks1', level: 'staff', name: 'Hiring activity', weight: 40, kpis: [
    k('kp1', 'h_calls', 'Candidate calls logged', 'sum', 'up', 20, 'd', 'calls', 2),
    k('kp2', 'h_fu', 'Candidate follow-ups up to date', 'avg', 'up', 95, 'd', '%', 2),
    k('kp3', 'h_sched', 'Interviews scheduled', 'sum', 'up', 8, 'w', 'interviews', 1),
  ] },
  { key: 'ks2', level: 'staff', name: 'Quality and speed', weight: 35, kpis: [
    k('kp4', 'h_pre', 'Pre-interview form done before Round 1', 'avg', 'up', 90, 'd', '%', 1),
    k('kp5', 'h_ivdone', 'Interviews with a completed scorecard', 'avg', 'up', 100, 'd', '%', 1),
    k('kp6', 'h_tth', 'Time to hire', 'avg', 'down', 21, 'd', 'days', 1),
  ] },
  { key: 'ks3', level: 'staff', name: 'Discipline and trust', weight: 25, kpis: [
    k('kp7', 'chk', 'Checklist completion', 'avg', 'up', 90, 'd', '%', 1),
    k('kp8', 'eod_rate', 'End-of-day reports submitted', 'avg', 'up', 90, 'd', '%', 1),
    k('kp9', 'verify_pass', 'Spot-checked tasks that passed', 'avg', 'up', 100, 'd', '%', 2),
    k('kp10', 'h_rounds', '30-minute floor rounds completed', 'avg', 'up', 90, 'd', '%', 2),
    k('kp11', 'h_ping', 'Surprise doctor checks answered on time', 'avg', 'up', 100, 'd', '%', 2),
  ] },
  { key: 'ka1', level: 'admin', name: 'Hiring outcomes', weight: 35, kpis: [
    k('kp12', 'h_tth', 'Time to hire', 'avg', 'down', 21, 'd', 'days', 1),
    k('kp13', 'h_offer', 'Offer acceptance', 'avg', 'up', 70, 'd', '%', 1),
    k('kp14', 'h_trp', 'TRP selection rate', 'avg', 'up', 60, 'd', '%', 1),
  ] },
  { key: 'ka2', level: 'admin', name: 'People operations', weight: 40, kpis: [
    k('kp15', 'h_att', 'Attendance register marked', 'avg', 'up', 100, 'd', '%', 1),
    k('kp16', 'h_grv', 'Grievances closed within SLA', 'avg', 'up', 90, 'd', '%', 1),
    k('kp17', 'h_ack', 'Policy acknowledgements', 'avg', 'up', 100, 'd', '%', 1),
    k('kp18', 'h_pay', 'Payroll approved on time', 'avg', 'up', 100, 'd', '%', 1),
  ] },
  { key: 'ka3', level: 'admin', name: 'Team and integrity', weight: 25, kpis: [
    k('kp19', 'team_chk', 'Team checklist completion', 'avg', 'up', 85, 'd', '%', 1),
    k('kp20', 'verify_pass', 'Spot-checked tasks that passed', 'avg', 'up', 100, 'd', '%', 1),
  ] },
];

const REVIEW_TYPES = { weekly: { name: 'Weekly check-in', every: 7 }, monthly: { name: 'Monthly review', every: 30 }, quarterly: { name: 'Quarterly appraisal', every: 90 } };
const REVIEW_DECISIONS = ['Continue', 'Increment recommended', 'Hold', 'Improvement plan', 'Promotion discussion'];

module.exports = { PROOF_TYPES, AUTO_CHECKS, TASK_LIBRARY, ROUND_AREAS, KPI_SOURCES, KRA_LIBRARY, REVIEW_TYPES, REVIEW_DECISIONS };
