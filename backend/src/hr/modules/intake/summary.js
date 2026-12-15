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

// Manpower requests and planned paid ads waiting for the HR Admin / Super Admin. Each carries its full details for
// the Approvals page (rows of label and value); a request also carries its job description, so the HR Admin reads
// the JD where they decide.
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const rowsOf = (pairs) => pairs.filter(([, value]) => value !== '' && value !== null && value !== undefined).map(([label, value]) => ({ label, value: String(value) }));
const jdView = (jd, attached) => (jd ? {
  attached, title: jd.title, roleFamily: roleFamilyOf(jd.roleFamily).name, purpose: jd.purpose || '',
  responsibilities: String(jd.responsibilities || '').split('\n').map((line) => line.trim()).filter(Boolean),
  skills: jd.skills || '', kras: jd.kras || '', notes: jd.notes || '', updatedByName: jd.updatedByName || jd.createdByName || '',
} : null);
const approvals = async () => {
  const HrHiringAd = require('./models/HrHiringAd');
  const HrJd = require('./models/HrJd');
  const [planned, ads] = await Promise.all([HrRequest.find({ status: 'Planned', 'review.state': { $ne: 'changes' } }).sort({ createdAt: 1 }).lean(), HrHiringAd.find({ status: 'Planned', 'review.state': { $ne: 'changes' } }).sort({ createdAt: 1 }).lean()]);
  const jds = planned.length ? await HrJd.find({ archived: { $ne: true } }).lean() : [];
  // The JD HR attached; when none was attached, the library's JD of the same role family (said so on the page).
  const jdOf = (r) => {
    const own = r.jd ? jds.find((j) => String(j._id) === String(r.jd)) : null;
    return own ? jdView(own, true) : jdView(jds.find((j) => j.roleFamily === r.roleFamily && r.roleFamily !== 'other'), false);
  };
  const adItems = ads.map((ad) => ({
    kind: 'ad', id: String(ad._id), title: `Hiring ad: ${ad.role}${ad.location ? `, ${ad.location}` : ''}`,
    detail: [`₹${(ad.dailyBudget || 0).toLocaleString('en-IN')} a day`, ad.start && `from ${ad.start}`, ad.createdByName && `by ${ad.createdByName}`].filter(Boolean).join(' · '),
    link: '/admin/hr/posts?tab=ads', approvePath: `/hr/intake/ads/${ad._id}/approve`, rejectPath: `/hr/intake/ads/${ad._id}/reject`, sendBackPath: `/hr/intake/ads/${ad._id}/send-back`,
    details: { rows: rowsOf([['Role', ad.role], ['Location', ad.location], ['Budget a day', money(ad.dailyBudget)], ['Starts', ad.start], ['Planned by', ad.createdByName], ['Notes', ad.notes]]) },
  }));
  return [...adItems, ...planned.map((r) => ({
    kind: 'request',
    id: String(r._id),
    title: `${r.role} × ${r.positions}`,
    detail: [r.department, r.priority && `${r.priority} priority`, r.reason, r.raisedByName && `raised by ${r.raisedByName}`].filter(Boolean).join(' · '),
    link: `${MANPOWER}?request=${r._id}`,
    approvePath: `/hr/intake/requests/${r._id}/approve`,
    rejectPath: `/hr/intake/requests/${r._id}/cancel`,
    sendBackPath: `/hr/intake/requests/${r._id}/send-back`,
    details: {
      rows: rowsOf([
        ['Role', r.role], ['Role family', roleFamilyOf(r.roleFamily).name], ['Department', r.department], ['Positions', r.positions], ['Priority', r.priority],
        ['Salary range a month', r.salaryMin || r.salaryMax ? `${money(r.salaryMin)} to ${money(r.salaryMax)}` : ''], ['Needed by', r.neededBy],
        ['Raised by', [r.raisedByName, r.raisedOn && `on ${r.raisedOn}`].filter(Boolean).join(' ')], ['Why it is needed', r.reason], ['Notes', r.notes],
      ]),
      jd: jdOf(r), jdAsked: true,
    },
  }))];
};

// What came back to HR from the HR Admin: requests and ads sent back for changes (until HR sends them again), and
// rejected ones HR has not read yet.
const returned = async () => {
  const HrHiringAd = require('./models/HrHiringAd');
  const back = { $or: [{ 'review.state': 'changes', status: 'Planned' }, { 'review.state': 'rejected', 'review.seenAt': null }] };
  const [requests, ads] = await Promise.all([HrRequest.find(back).lean(), HrHiringAd.find(back).lean()]);
  const item = (kind, doc, title, link, base) => ({
    kind, id: String(doc._id), state: doc.review.state, title, note: doc.review.note || '', byName: doc.review.byName || '', at: doc.review.at || null, link,
    ...(doc.review.state === 'changes' ? { resendPath: `${base}/resubmit` } : { seenPath: `${base}/seen` }),
  });
  return [
    ...requests.map((r) => item('request', r, `${r.role} × ${r.positions}`, `${MANPOWER}?request=${r._id}`, `/hr/intake/requests/${r._id}`)),
    ...ads.map((ad) => item('ad', ad, `Hiring ad: ${ad.role}${ad.location ? `, ${ad.location}` : ''}`, '/admin/hr/posts?tab=ads', `/hr/intake/ads/${ad._id}`)),
  ];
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

module.exports = { returned, journey, approvals, inbox, forEmployee, today, analytics };
