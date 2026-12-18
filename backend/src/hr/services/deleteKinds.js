// What the HR Admin can delete, and the rule of each kind. A kind says: its model, how the record is named, what
// stops the delete (`blockers`: lines the admin reads; the record is then left alone) and what goes with it
// (`children`: deleted together and kept in the same "deleted record", so a restore brings everything back).
// A new kind is one entry here; the delete button, the copy that is kept and the restore come by themselves.
const HrRequest = require('../models/HrRequest');
const HrCandidate = require('../models/HrCandidate');
const HrOffer = require('../models/HrOffer');
const HrJd = require('../modules/intake/models/HrJd');
const HrJobPost = require('../modules/intake/models/HrJobPost');
const HrHiringAd = require('../modules/intake/models/HrHiringAd');
const HrInterview = require('../modules/interviews/models/HrInterview');
const HrScorecard = require('../modules/interviews/models/HrScorecard');
const HrEmployee = require('../models/HrEmployee');
const User = require('../../models/User');
const HrAttendance = require('../modules/attendance/models/HrAttendance');
const HrLeave = require('../modules/attendance/models/HrLeave');
const HrAdvance = require('../modules/attendance/models/HrAdvance');
const HrPayRun = require('../modules/attendance/models/HrPayRun');
const { HrIncentiveRule, HrIncentiveEntry } = require('../modules/attendance/models/HrIncentive');
const HrOnboarding = require('../modules/joining/models/HrOnboarding');
const HrProbation = require('../modules/joining/models/HrProbation');
const HrTrp = require('../modules/joining/models/HrTrp');
const HrFeedback = require('../modules/joining/models/HrFeedback');
const HrKpiEntry = require('../modules/joining/models/HrKpiEntry');
const HrIncrement = require('../modules/joining/models/HrIncrement');
const HrPip = require('../modules/joining/models/HrPip');
const HrSkillRating = require('../modules/joining/models/HrSkillRating');
const HrPerfDecision = require('../modules/joining/models/HrPerfDecision');
const HrTraining = require('../modules/joining/models/HrTraining');
const { HrLetterTemplate, HrLetter, HrPolicy, HrPolicyAck, HrExit, HrGrievance, HrKudos, HrPulse, HrEvent } = require('../modules/policy/models');

const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const dayText = (d) => (d ? String(d).split('-').reverse().join('-') : '');

const KINDS = {
  request: {
    label: 'Hiring request', model: HrRequest, area: 'manpower', title: (d) => `${d.role}${d.positions > 1 ? ` × ${d.positions}` : ''}`,
    blockers: async (d) => {
      const [posts, candidates] = await Promise.all([HrJobPost.countDocuments({ request: d._id }), HrCandidate.countDocuments({ request: d._id })]);
      return [
        Number(d.filled) > 0 && `${many(d.filled, 'person')} joined on this request`,
        posts > 0 && `${many(posts, 'job post')} belong to it: delete them first`,
        candidates > 0 && `${many(candidates, 'candidate')} applied on it: delete them first`,
      ];
    },
  },
  jd: {
    label: 'Job description', model: HrJd, area: 'manpower', title: (d) => d.title,
    blockers: async (d) => { const n = await HrRequest.countDocuments({ jd: d._id, status: { $in: ['Planned', 'Approved', 'Open'] } }); return [n > 0 && `${many(n, 'running hiring request')} use this JD`]; },
  },
  post: {
    label: 'Job post', model: HrJobPost, area: 'posts', title: (d) => `${d.role} on ${d.channel}`,
    blockers: async (d) => { const n = await HrCandidate.countDocuments({ post: d._id }); return [n > 0 && `${many(n, 'applicant')} came from this post: close the post instead, or delete them first`]; },
  },
  ad: { label: 'Hiring ad', model: HrHiringAd, area: 'posts', title: (d) => `Meta hiring ad: ${d.role}` },
  candidate: {
    label: 'Candidate', model: HrCandidate, area: 'candidates', title: (d) => `${d.name}${d.role ? ` (${d.role})` : ''}`,
    blockers: async (d) => [Boolean(d.employee) && (await HrEmployee.exists({ _id: d.employee })) && 'This candidate joined and is an employee now: delete the employee record first'],
    children: (d) => [
      { model: HrInterview, label: 'interview', filter: { candidate: d._id } },
      { model: HrScorecard, label: 'scorecard', filter: { candidate: d._id } },
      { model: HrOffer, label: 'offer', filter: { candidate: d._id } },
    ],
  },

  // ---- People ----
  employee: {
    label: 'Employee', model: HrEmployee, area: 'employees', title: (d) => `${d.name || 'Employee'}${d.code ? ` (${d.code})` : ''}`,
    // The pages know a person by the login id or by the HR record id.
    locate: (id) => ({ $or: [{ _id: id }, { user: id }] }),
    blockers: async (d) => [
      Boolean(d.user) && (await User.exists({ _id: d.user })) && 'This person has a login. Logins are removed where they are made (Team Members or Roles & Access); or use "Not an employee" on this page',
    ],
    children: (d) => [
      [HrAttendance, 'attendance day'], [HrLeave, 'leave request'], [HrAdvance, 'advance'], [HrIncentiveEntry, 'incentive entry', 'incentive entries'],
      [HrOnboarding, 'onboarding checklist'], [HrProbation, 'probation record'], [HrTrp, 'TRP record'], [HrFeedback, 'feedback note'],
      [HrKpiEntry, 'KPI entry', 'KPI entries'], [HrIncrement, 'salary change'], [HrPip, 'PIP'], [HrSkillRating, 'skill rating'], [HrPerfDecision, 'performance decision'],
      [HrLetter, 'letter'], [HrPolicyAck, 'policy acknowledgement'], [HrExit, 'exit case'],
    ].map(([model, label, more]) => ({ model, label, more, filter: { employee: d._id } })),
  },

  // ---- Letters, policies, grievances, culture ----
  letterTemplate: { label: 'Letter template', model: HrLetterTemplate, area: 'letters', title: (d) => d.name },
  letter: { label: 'Issued letter', model: HrLetter, area: 'letters', title: (d) => `${d.templateName || 'Letter'} for ${d.personName || 'someone'}${d.issuedOn ? `, ${dayText(d.issuedOn)}` : ''}` },
  policy: {
    label: 'Policy', model: HrPolicy, area: 'policies', title: (d) => `${d.title} (v${d.version})`,
    children: (d) => [{ model: HrPolicyAck, label: 'acknowledgement', filter: { policy: d._id } }],
  },
  grievance: { label: 'Grievance', model: HrGrievance, area: 'grievances', title: (d) => `${d.type}, ${dayText(d.date)}${d.department ? ` (${d.department})` : ''}` },
  kudos: { label: 'Kudos', model: HrKudos, area: 'culture', title: (d) => `Kudos to ${d.toName || 'someone'}, ${dayText(d.date)}` },
  pulse: { label: 'Pulse answer', model: HrPulse, area: 'culture', title: (d) => `Pulse answer${d.department ? ` (${d.department})` : ''}, ${dayText(d.date)}` },
  event: { label: 'Event', model: HrEvent, area: 'culture', title: (d) => `${d.title}${d.date ? `, ${dayText(d.date)}` : ''}` },

  // ---- Attendance and pay ----
  leave: {
    label: 'Leave request', model: HrLeave, area: 'leave', title: (d) => `${d.employeeName || 'Leave'}: ${d.type}, ${dayText(d.from)}${d.to !== d.from ? ` to ${dayText(d.to)}` : ''} (${d.status})`,
    blockers: async (d) => [d.status === 'Approved' && 'This leave is approved, so its days are marked in the register and on the Care Schedule: cancel the leave first, then delete it'],
  },
  advance: {
    label: 'Advance', model: HrAdvance, area: 'payroll', title: (d) => `Advance of ₹${d.amount}, ${dayText(d.date)}`,
    blockers: async (d) => [(d.recoveries || []).length > 0 && `${many(d.recoveries.length, 'month')} of recovery already cut from salary: close the advance instead`],
  },
  incentiveRule: { label: 'Incentive rule', model: HrIncentiveRule, area: 'payroll', title: (d) => `${d.metric} (${d.roleFamily})` },
  incentiveEntry: {
    label: 'Incentive entry', model: HrIncentiveEntry, area: 'payroll', title: (d) => `${d.metric}: ${d.achieved}, ${d.month}`,
    blockers: async (d) => { const run = await HrPayRun.findOne({ month: d.month, status: { $in: ['Approved', 'Paid'] } }).select('status').lean(); return [Boolean(run) && `The salary of ${d.month} is ${run.status.toLowerCase()} with this entry in it`]; },
  },

  // ---- Training and performance ----
  training: { label: 'Training session', model: HrTraining, area: 'training', title: (d) => `${d.topic}${d.date ? `, ${dayText(d.date)}` : ''}` },
  feedback: { label: 'Feedback note', model: HrFeedback, area: 'performance', title: (d) => `${d.type} feedback, ${dayText(d.date)}${d.fromName ? ` (from ${d.fromName})` : ''}` },
  pip: { label: 'PIP', model: HrPip, area: 'performance', title: (d) => `PIP from ${dayText(d.start)} (${d.status})` },
  increment: {
    label: 'Salary change', model: HrIncrement, area: 'performance', title: (d) => `₹${d.fromCtc} to ₹${d.toCtc} from ${dayText(d.effectiveFrom)} (${d.status})`,
    blockers: async (d) => [d.status === 'Approved' && 'This salary change is approved and the pay was changed with it'],
  },
};

const kindList = () => Object.entries(KINDS).map(([key, k]) => ({ key, label: k.label }));
module.exports = { KINDS, kindList, many };
