// The joining module's starting libraries, from the sample HR system. They are copied into the database the first
// time the module is used (models/HrJoiningLibrary), and the HR Admin edits them there.

// Onboarding checklist: [phase, task, owner] - owner 'hr' or 'mgr' (the manager).
const ONB_ITEMS = [
  ['Before joining', 'Offer accepted; joining date and time confirmed in writing', 'hr'],
  ['Before joining', 'Document list sent (ID, address proof, education, previous relieving letter, photos)', 'hr'],
  ['Before joining', 'Manager briefed; buddy assigned', 'hr'],
  ['Before joining', 'Workstation, SIM or phone, and logins prepared', 'mgr'],
  ['Day 1', 'Welcome, tour, introductions', 'hr'],
  ['Day 1', 'Documents collected and verified (originals seen)', 'hr'],
  ['Day 1', 'Policies explained; acknowledgements signed', 'hr'],
  ['Day 1', 'Systems logins; added to the right WhatsApp groups', 'mgr'],
  ['Day 1', 'TRP Day 1 plan completed; end-of-day report submitted', 'mgr'],
  ['Day 2', 'TRP Day 2 plan completed; supervised work', 'mgr'],
  ['Day 2', 'TRP scorecard completed; decision meeting held', 'hr'],
  ['Day 2', 'Decision communicated: Select, Extend or Not selected', 'hr'],
  ['After selection', 'Appointment letter issued; salary structure created in payroll', 'hr'],
  ['After selection', 'Attendance, leave and payroll set up', 'hr'],
  ['Week 1', '30-60-90 plan shared; KPIs and KRAs explained and acknowledged', 'mgr'],
  ['Week 1', 'Training modules scheduled', 'mgr'],
  ['Day 30', '30-day review: score, feedback, concerns', 'mgr'],
  ['Day 60', '60-day review', 'mgr'],
  ['Day 90', 'Probation review: confirm, extend or exit', 'hr'],
  ['Day 90', 'Confirmation letter and notice terms updated', 'hr'],
];

// TRP scorecard: [criterion, weight, critical].
const TRP_CRIT = [
  ['Punctuality and attendance', 2, true],
  ['Attitude and receptiveness to feedback', 2, true],
  ['Integrity and honesty', 2, true],
  ['Learning speed', 1.5, false],
  ['Communication', 1.5, false],
  ['Role aptitude (task, role-play or test)', 2, false],
  ['Discipline with systems (checklist, reports, CRM)', 1.5, false],
  ['Teamwork and respect', 1, false],
];

const TRP_NOT = [
  'Absent or late without informing, or repeated lateness',
  'Any integrity issue: false reporting, misrepresented experience or documents',
  'Does not accept or apply feedback',
  'Cannot do the basic tasks of the role even after coaching',
  'Patient or parent handling concern (rudeness, promises, sharing information)',
  'Refuses systems or tracking (reports, CRM, recordings)',
];

// TRP Day 1 timetable (all roles): [time, activity].
const TRP_DAY1 = [
  ['10:00', 'Welcome by HR; clinic tour; meet the team and manager'],
  ['10:30', 'Our story, the 5 pillars, values; what we never say (no cure or guarantee claims)'],
  ['11:30', 'Policies in brief: attendance, confidentiality, conduct, call recording; acknowledge'],
  ['12:15', 'Systems: logins, CRM, checklists, daily report'],
  ['13:30', 'Lunch with the team'],
  ['14:15', 'Role module: see the role plan'],
  ['16:30', 'Practice and quiz'],
  ['18:00', 'Review with the manager: what went well, what to improve'],
  ['18:45', 'Submit the first end-of-day report'],
];

// Role module and Day 2, per role family.
const TRP_ROLE = {
  counsellor: ['Listen to 5 recorded calls (good and poor) with the call scorecard', 'Learn lead stages, tags (Qualified, Fake, Not interested) and the follow-up cadence', 'Practise the opening, discovery questions and objection handling in pairs', 'Shadow a senior counsellor on live calls for 2 hours', 'Day 2: make supervised live calls, 15 or more; manager scores each call'],
  postcounsellor: ['Learn the patient journey: consultation, package, medicine, follow-up, review', 'Shadow patient follow-up calls and WhatsApp messages', 'Practise explaining packages and handling concerns', 'Learn documentation and handoff to the doctor', 'Day 2: handle supervised follow-ups; manager reviews notes'],
  reception: ['Registration, appointment and billing process; the patient register', 'Phone etiquette and the greeting script', 'Handling waiting-room situations and emergencies', 'Confidentiality and patient privacy rules', 'Day 2: run the desk with supervision for half a day'],
  clinical: ['Patient file preparation and note format', 'Parent communication and ethics, including what not to say', 'Child handling basics and session support', 'Coordination with doctor, medicine team and counsellors', 'Day 2: assist in 3 consultations; supervisor feedback'],
  doctor: ['Orientation to systems, templates and the care process', 'Patient flow, documentation and follow-up norms', 'Medicine ordering and dispatch process', 'Review with the owner'],
  medicine: ['Hygiene, safety and the preparation SOP', 'Order verification, batch and expiry records', 'Packing, labelling and dispatch handoff', 'Error-proofing: double check and sign-off', 'Day 2: prepare supervised orders; QC check by the lead'],
  dispatch: ['Packing standards and address verification', 'Courier booking and tracking', 'Damaged or lost parcel process', 'Daily dispatch reconciliation', 'Day 2: dispatch supervised orders'],
  accounts: ['Payment verification and reconciliation process', 'Expense approvals and bill handling', 'Payroll inputs and monthly calendar', 'Reports for the owner', 'Day 2: reconcile a sample day; reviewed by the owner'],
  marketing: ['Brand, claims and compliance checklist', 'Content calendar, pipeline and approvals', 'Platform checklists and daily report', 'Tools and access', 'Day 2: produce a sample piece and a plan for the week; review'],
  hr: ['HR systems, policies and templates', 'Hiring pipeline and interview kit', 'Attendance and payroll calendar', 'Confidentiality and grievance handling', 'Day 2: run a supervised screening call'],
  manager: ['Team structure, KPIs and scorecards', 'Daily and weekly rhythm', 'Feedback and escalation rules', 'Day 2: lead a huddle and give feedback with supervision'],
  other: ['Role orientation with the manager', 'Systems and policies', 'Practice tasks', 'Day 2: supervised work and review'],
};

const SKILLS = ['Communication', 'Role skills', 'Systems and CRM', 'Patient and parent handling', 'Documentation', 'Compliance and ethics', 'Teamwork'];

// KPI library: [role family, KPI, kind avg|sum, target, unit, per d|w|m]. "Better when" lower for counts of bad things.
const LOWER_IS_BETTER = /time to hire|waiting|error|complaint|wrong|differences|attrition|exits/i;
const KPI0 = [
  ['counsellor', 'Calls made per day', 'avg', 60, 'calls', 'd'],
  ['counsellor', 'Connected calls above 3 minutes per day', 'avg', 20, 'calls', 'd'],
  ['counsellor', 'Appointments booked per week', 'sum', 10, 'appts', 'w'],
  ['counsellor', 'Follow-ups done on time', 'avg', 90, '%', 'd'],
  ['counsellor', 'Lead to patient conversion', 'avg', 10, '%', 'm'],
  ['counsellor', 'Call quality score (manager review)', 'avg', 75, 'score', 'd'],
  ['postcounsellor', 'Patient follow-ups done on time', 'avg', 90, '%', 'd'],
  ['postcounsellor', 'Package renewal rate', 'avg', 60, '%', 'm'],
  ['postcounsellor', 'Patient satisfaction (feedback)', 'avg', 4, '/5', 'm'],
  ['postcounsellor', 'Complaints received', 'sum', 0, 'cases', 'm'],
  ['reception', 'Calls answered', 'avg', 95, '%', 'd'],
  ['reception', 'Register accuracy (errors found)', 'sum', 0, 'errors', 'w'],
  ['reception', 'Average waiting time', 'avg', 15, 'min', 'd'],
  ['clinical', 'Notes completed same day', 'avg', 95, '%', 'd'],
  ['clinical', 'Parent feedback', 'avg', 4, '/5', 'm'],
  ['medicine', 'Orders prepared on time', 'avg', 95, '%', 'd'],
  ['medicine', 'Order errors', 'sum', 0, 'errors', 'm'],
  ['medicine', 'Stock record accuracy', 'avg', 98, '%', 'w'],
  ['dispatch', 'Dispatched on time', 'avg', 95, '%', 'd'],
  ['dispatch', 'Wrong or damaged parcels', 'sum', 0, 'parcels', 'm'],
  ['accounts', 'Payments verified within 24 hours', 'avg', 95, '%', 'd'],
  ['accounts', 'Reconciliation differences', 'sum', 0, 'cases', 'm'],
  ['accounts', 'Payroll inputs ready by the 25th', 'avg', 100, '%', 'm'],
  ['hr', 'Time to hire (days)', 'avg', 21, 'days', 'm'],
  ['hr', 'Offer acceptance rate', 'avg', 70, '%', 'm'],
  ['hr', 'TRP selection rate', 'avg', 60, '%', 'm'],
  ['hr', 'Attendance marked daily', 'avg', 100, '%', 'd'],
  ['hr', 'Grievances closed within SLA', 'avg', 90, '%', 'm'],
  ['manager', 'Team average score', 'avg', 75, 'score', 'm'],
  ['manager', 'Reviews held on time', 'avg', 100, '%', 'm'],
  ['manager', 'Team attrition', 'sum', 0, 'exits', 'm'],
];

// The standard refresher trainings (the sample's starting calendar), added with one button.
const STANDARD_TRAININGS = [
  ['Brand, claims and patient privacy refresher', 'ALL', 'Monthly'],
  ['Call quality review', 'counsellor', 'Monthly'],
  ['First aid and child safety', 'ALL', 'Quarterly'],
  ['Systems and reports refresher', 'ALL', 'Quarterly'],
];

// Learning path per role family (Training > Learning paths).
const learningPath = (family) => [
  ['Days 1 to 2', 'TRP: Day 1 plan and the role module'],
  ['Weeks 1 to 2', (TRP_ROLE[family] || TRP_ROLE.other)[0]],
  ['Weeks 3 to 4', 'Shadow and practise with feedback'],
  ['Day 30, 60, 90', 'Review with KPIs and feedback'],
  ['Ongoing', 'Monthly refresher, quarterly skill rating, Friday learning hour'],
];

module.exports = { ONB_ITEMS, TRP_CRIT, TRP_NOT, TRP_DAY1, TRP_ROLE, SKILLS, KPI0, LOWER_IS_BETTER, STANDARD_TRAININGS, learningPath };
