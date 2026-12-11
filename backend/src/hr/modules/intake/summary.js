// What the intake module (Manpower & JDs, Job Posts, Candidates) tells the shared HR pages: HR Dashboard, Owner
// Control Room, journey bars and Employee 360°. Every function returns empty results instead of failing.
const HrRequest = require('../../models/HrRequest');
const HrCandidate = require('../../models/HrCandidate');
const HrEmployee = require('../../models/HrEmployee');
const { today: todayOf } = require('../../utils/dates');
const { roleFamilyOf } = require('../../constants');
const { loadAll } = require('./data');
const R = require('./rules');

const CANDIDATES = '/admin/hr/candidates';
const MANPOWER = '/admin/hr/manpower';

// openPositions, toApprove, livePosts, notPosted, activeCandidates, followUpsDue
const journey = async ({ today } = {}) => {
  const { requests, posts, candidates } = await loadAll();
  return R.journeyOf({ requests, posts, candidates, today: today || todayOf() });
};

// Manpower requests and planned paid ads waiting for the HR Admin / Super Admin.
const approvals = async () => {
  const HrHiringAd = require('./models/HrHiringAd');
  const [planned, ads] = await Promise.all([HrRequest.find({ status: 'Planned' }).sort({ createdAt: 1 }).lean(), HrHiringAd.find({ status: 'Planned' }).sort({ createdAt: 1 }).lean()]);
  const adItems = ads.map((ad) => ({
    kind: 'ad', id: String(ad._id), title: `Hiring ad: ${ad.role}${ad.location ? `, ${ad.location}` : ''}`,
    detail: [`₹${(ad.dailyBudget || 0).toLocaleString('en-IN')} a day`, ad.start && `from ${ad.start}`, ad.createdByName && `by ${ad.createdByName}`].filter(Boolean).join(' · '),
    link: '/admin/hr/posts?tab=ads', approvePath: `/hr/intake/ads/${ad._id}/approve`, rejectPath: `/hr/intake/ads/${ad._id}/reject`,
  }));
  return [...adItems, ...planned.map((r) => ({
    kind: 'request',
    id: String(r._id),
    title: `${r.role} × ${r.positions}`,
    detail: [r.department, r.priority && `${r.priority} priority`, r.reason, r.raisedByName && `raised by ${r.raisedByName}`].filter(Boolean).join(' · '),
    link: `${MANPOWER}?request=${r._id}`,
    approvePath: `/hr/intake/requests/${r._id}/approve`,
    rejectPath: `/hr/intake/requests/${r._id}/cancel`,
  }))];
};

// Candidate follow-ups due today or overdue, and requests waiting for approval.
const inbox = async ({ today } = {}) => {
  const now = today || todayOf();
  const [due, planned] = await Promise.all([
    HrCandidate.find({ nextFollowUp: { $gt: '', $lte: now }, stage: { $in: R.FOLLOW_UP_STAGES } }).select('name stage nextFollowUp').lean(),
    HrRequest.countDocuments({ status: 'Planned' }),
  ]);
  const overdue = due.filter((c) => c.nextFollowUp < now);
  const items = [];
  if (overdue.length) items.push({ tone: 'bad', text: `${overdue.length} candidate follow-up${overdue.length === 1 ? ' is' : 's are'} overdue`, link: `${CANDIDATES}?tab=followups` });
  if (due.length - overdue.length) items.push({ tone: 'warn', text: `${due.length - overdue.length} candidate follow-up${due.length - overdue.length === 1 ? '' : 's'} due today`, link: `${CANDIDATES}?tab=followups` });
  if (planned) items.push({ tone: 'info', text: `${planned} manpower request${planned === 1 ? '' : 's'} waiting for approval`, link: MANPOWER });
  return items;
};

// The candidate record the employee came from.
const forEmployee = async (profileId) => {
  const profile = await HrEmployee.findById(profileId).select('candidate').lean();
  const candidate = profile?.candidate
    ? await HrCandidate.findById(profile.candidate).lean()
    : await HrCandidate.findOne({ employee: profileId }).lean();
  if (!candidate) return { sections: [] };
  const request = candidate.request ? await HrRequest.findById(candidate.request).select('role status').lean() : null;
  const pre = (key) => (candidate.preForm || []).find((a) => a.key === key)?.value || '';
  return {
    sections: [{
      key: 'hiring',
      title: 'Hiring record',
      link: `${CANDIDATES}/${candidate._id}`,
      rows: [
        { label: 'Applied for', value: candidate.role || roleFamilyOf(candidate.roleFamily).name, sub: request ? `Request: ${request.role} (${request.status})` : '' },
        { label: 'Source', value: candidate.source || '' },
        { label: 'Experience', value: `${candidate.experienceYears || 0} years`, sub: pre('cur') ? `Last employer: ${pre('cur')}` : '' },
        { label: 'Calls logged', value: String((candidate.calls || []).length) },
        { label: 'References', value: [pre('r1'), pre('r2')].filter(Boolean).join('; ') || 'Not recorded' },
      ],
    }],
  };
};

// Candidate calls logged today (the HR Dashboard tile).
const today = async ({ today: day } = {}) => {
  const date = day || todayOf();
  const rows = await HrCandidate.aggregate([{ $unwind: '$calls' }, { $match: { 'calls.date': date } }, { $count: 'n' }]);
  return { callsToday: rows[0]?.n || 0 };
};

// What hiring costs (HR Analytics): posting spend, and spend ÷ people who joined.
const analytics = async () => {
  const HrJobPost = require('./models/HrJobPost');
  const [spend, joined] = await Promise.all([
    HrJobPost.aggregate([{ $group: { _id: null, total: { $sum: '$cost' } } }]),
    HrCandidate.countDocuments({ stage: 'Joined (TRP)' }),
  ]);
  const postingSpend = spend[0]?.total || 0;
  return { postingSpend, costPerHire: joined && postingSpend ? Math.round(postingSpend / joined) : null };
};

module.exports = { journey, approvals, inbox, forEmployee, today, analytics };
