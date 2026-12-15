// What the policy module tells the shared HR pages (HR Dashboard, Owner Control Room, journey bars, Employee 360°).
const { today, addDays, daysBetween } = require('../../utils/dates');
const { HrExit, HrGrievance, HrPolicy, HrPolicyAck, HrLetter } = require('./models');

const CLOSED_GRIEVANCE = ['Resolved', 'Closed'];
const page = (path) => `/admin/hr/${path}`;

// Journey: openExits (not Closed), exitsToAcknowledge (Received).
const journey = async () => {
  const [openExits, exitsToAcknowledge] = await Promise.all([HrExit.countDocuments({ status: { $ne: 'Closed' } }), HrExit.countDocuments({ status: 'Received' })]);
  return { openExits, exitsToAcknowledge };
};

// Full and final settlements waiting for the HR Admin / Super Admin.
const approvals = async () => {
  const waiting = await HrExit.find({ 'fnf.status': 'submitted' }).select('personName lastWorkingDay fnf').lean();
  return waiting.map((x) => ({
    kind: 'fnf', id: String(x._id), title: `Full and final: ${x.personName}`,
    detail: `Net ${x.fnf?.result?.net < 0 ? 'minus ' : ''}Rs ${Math.abs(x.fnf?.result?.net || 0).toLocaleString('en-IN')} · last working day ${x.lastWorkingDay || 'not set'} · sent by ${x.fnf?.submittedByName || 'HR'}`,
    link: `${page('exits')}?exit=${x._id}`, approvePath: `/hr/policy/exits/${x._id}/fnf/approve`, rejectPath: `/hr/policy/exits/${x._id}/fnf/reject`,
  }));
};

// HR's work due: exits to acknowledge, last working days this week, grievances past their date or open > 7 days,
// policy acknowledgements pending.
const inbox = async (args = {}) => {
  const day = args.today || today();
  const items = [];
  const [received, ending, grievances, policies] = await Promise.all([
    HrExit.find({ status: 'Received' }).select('personName resignationDate').lean(),
    HrExit.find({ status: { $ne: 'Closed' }, lastWorkingDay: { $gte: day, $lte: addDays(day, 7) } }).select('personName lastWorkingDay').lean(),
    // Restricted cases are counted, never named (the inbox is seen by the whole HR team).
    HrGrievance.find({ status: { $nin: CLOSED_GRIEVANCE } }).select('date resolveBy restricted type').lean(),
    HrPolicy.find({ isActive: { $ne: false } }).select('version').lean(),
  ]);
  received.forEach((x) => items.push({ tone: 'bad', text: `Acknowledge the resignation of ${x.personName} (received ${x.resignationDate})`, link: `${page('exits')}?exit=${x._id}` }));
  ending.forEach((x) => items.push({ tone: 'warn', text: `${x.personName}: last working day ${x.lastWorkingDay === day ? 'today' : x.lastWorkingDay}. Handover, assets and access.`, link: `${page('exits')}?exit=${x._id}` }));
  const late = grievances.filter((g) => (g.resolveBy && g.resolveBy < day) || (g.date && daysBetween(g.date, day) > 7));
  if (late.length) items.push({ tone: 'bad', text: `${late.length} grievance case${late.length === 1 ? '' : 's'} past the resolve-by date or open over 7 days`, link: page('grievances') });
  if (policies.length) {
    try {
      const { workingPeople } = require('../../services/people');
      const people = await workingPeople();
      const acks = await HrPolicyAck.find({ policy: { $in: policies.map((p) => p._id) } }).select('policy employee version').lean();
      const current = new Map(policies.map((p) => [String(p._id), p.version]));
      const have = new Set(acks.filter((a) => current.get(String(a.policy)) === a.version).map((a) => `${a.policy}:${a.employee}`));
      // A person without an HR record yet has acknowledged nothing.
      const pending = policies.reduce((sum, p) => sum + people.filter((person) => !(person.profileId && have.has(`${p._id}:${person.profileId}`))).length, 0);
      if (pending) items.push({ tone: 'info', text: `${pending} policy acknowledgement${pending === 1 ? '' : 's'} pending`, link: `${page('policies')}?tab=acks` });
    } catch (error) { /* the count is a reminder; skip it if people cannot be read */ }
  }
  return items;
};

// One person's letters, policy acknowledgements, exit case and grievances (restricted cases only counted).
const forEmployee = async (profileId) => {
  if (!profileId) return { sections: [] };
  const [letters, acks, policies, exitCase, raised] = await Promise.all([
    HrLetter.find({ employee: profileId }).sort({ createdAt: -1 }).limit(30).lean(),
    HrPolicyAck.find({ employee: profileId }).lean(),
    HrPolicy.find({ isActive: { $ne: false } }).select('title version').lean(),
    HrExit.findOne({ employee: profileId }).sort({ createdAt: -1 }).lean(),
    HrGrievance.find({ $or: [{ raisedBy: profileId, anonymous: { $ne: true } }, { against: profileId }] }).select('date type status restricted raisedBy').lean(),
  ]);
  const sections = [];
  sections.push({
    key: 'letters', title: 'Letters issued', link: `${page('letters')}?tab=issued`,
    rows: letters.map((l) => ({ label: l.templateName, value: l.issuedOn, sub: [l.sentBy, l.byName && `by ${l.byName}`, l.signedFile && 'signed copy kept'].filter(Boolean).join(' · ') })),
  });
  sections.push({
    key: 'policies', title: 'Policy acknowledgements', link: `${page('policies')}?tab=acks`,
    rows: policies.map((p) => { const a = acks.find((x) => String(x.policy) === String(p._id) && x.version === p.version); return { label: `${p.title} (v${p.version})`, value: a ? `Acknowledged ${a.date}` : 'Pending', tone: a ? 'good' : 'warn' }; }),
  });
  if (exitCase) {
    sections.push({
      key: 'exit', title: 'Exit', link: `${page('exits')}?exit=${exitCase._id}`,
      rows: [
        { label: 'Step', value: exitCase.outcome === 'withdrawn' ? 'Withdrawn' : exitCase.status, tone: exitCase.status === 'Closed' ? '' : 'warn' },
        { label: 'Resignation received', value: exitCase.resignationDate || '' },
        { label: 'Last working day', value: exitCase.lastWorkingDay || '' },
        { label: 'Notice', value: `${exitCase.noticeDays} days`, sub: exitCase.daysServed !== null && exitCase.daysServed !== undefined ? `${exitCase.daysServed} served` : '' },
        { label: 'Full and final', value: exitCase.fnf?.status || 'draft' },
      ],
    });
  }
  sections.push({
    key: 'grievances', title: 'Grievances', link: page('grievances'),
    rows: raised.filter((g) => !g.restricted).map((g) => ({ label: g.type, value: g.status, sub: `${g.date} · ${String(g.raisedBy) === String(profileId) ? 'raised by them' : 'about them'}`, tone: CLOSED_GRIEVANCE.includes(g.status) ? '' : 'warn' }))
      .concat(raised.some((g) => g.restricted) ? [{ label: 'Restricted cases', value: String(raised.filter((g) => g.restricted).length), sub: 'Seen only by the HR Admin and the Super Admin' }] : []),
  });
  return { sections };
};

// Today tiles: open grievances and those past their resolve-by date.
const todayCounts = async (args = {}) => {
  const day = args.today || today();
  const [openGrievances, grievancesPastDue] = await Promise.all([
    HrGrievance.countDocuments({ status: { $nin: CLOSED_GRIEVANCE } }),
    HrGrievance.countDocuments({ status: { $nin: CLOSED_GRIEVANCE }, resolveBy: { $gt: '', $lt: day } }),
  ]);
  return { openGrievances, grievancesPastDue };
};

// Reports: % of (working people x policies in use) acknowledged (null when there is nothing to count), open grievances.
const analytics = async () => {
  const [policies, openGrievances] = await Promise.all([HrPolicy.find({ isActive: { $ne: false } }).select('version').lean(), HrGrievance.countDocuments({ status: { $nin: CLOSED_GRIEVANCE } })]);
  let policiesAcknowledged = null;
  try {
    const { workingPeople } = require('../../services/people');
    const people = await workingPeople();
    const slots = people.length * policies.length;
    if (slots) {
      const current = new Map(policies.map((p) => [String(p._id), p.version]));
      const ids = new Set(people.filter((p) => p.profileId).map((p) => p.profileId));
      const acks = await HrPolicyAck.find({ policy: { $in: policies.map((p) => p._id) } }).select('policy employee version').lean();
      const done = acks.filter((a) => current.get(String(a.policy)) === a.version && ids.has(String(a.employee))).length;
      policiesAcknowledged = Math.round((done / slots) * 100);
    }
  } catch (error) { policiesAcknowledged = null; }
  return { policiesAcknowledged, openGrievances };
};

// What came back to HR from the HR Admin: a full and final not approved (until HR corrects it and sends it again).
const returned = async () => {
  const back = await HrExit.find({ 'fnf.status': 'rejected', status: { $ne: 'Closed' } }).select('personName fnf').lean();
  return back.map((x) => ({ kind: 'fnf', id: String(x._id), state: 'changes', title: `Full and final: ${x.personName}`, note: x.fnf?.decisionNote || '', byName: x.fnf?.decidedByName || '', at: x.fnf?.decidedAt || null, link: `${page('exits')}?exit=${x._id}` }));
};

// Sidebar counts of the HR login: resignations to acknowledge, and grievance cases still open.
const navCounts = async () => {
  const [exits, grievances] = await Promise.all([HrExit.countDocuments({ status: 'Received' }), HrGrievance.countDocuments({ status: 'Open' })]);
  return { exits, grievances };
};

module.exports = { navCounts, returned, journey, approvals, inbox, forEmployee, today: todayCounts, analytics };
