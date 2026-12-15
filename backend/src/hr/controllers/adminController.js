const HrActivity = require('../models/HrActivity');
const HrOffer = require('../models/HrOffer');
const { asyncHandler } = require('../../middleware/errorHandler');
const { collect } = require('../services/journey');
const { loadSettings } = require('../services/people');
const { today, addDays } = require('../utils/dates');

// The HR Admin's own pages (Admin panel; HR Admin and Super Admin only, see routes.js).

// The decisions the activity log records (each module logs its approvals and rejections in these words).
const DECIDED = /(approved|rejected|sent back|not approved|confirmed|not confirmed|probation extended|pip started|request cancelled|payroll (approved|marked paid|reopened)|^ad (approved|rejected))/i;
const AREA_KIND = { candidates: 'request', manpower: 'request', requests: 'request', posts: 'ad', payroll: 'payroll', exits: 'fnf', onboarding: 'probation', performance: 'increment', attendance: 'leave' };

// The decisions taken, newest first (read from the activity log).
const decidedList = async () => {
  const log = await HrActivity.find({}).sort({ at: -1 }).limit(600).lean();
  return log.filter((a) => DECIDED.test(a.action || '')).slice(0, 150).map((a) => ({
    id: String(a._id), at: a.at, byName: a.byName, action: a.action, text: a.text, area: a.area,
    kind: /ad (approved|rejected)/i.test(a.action) ? 'ad' : /pip/i.test(a.action) ? 'pip' : /salary/i.test(a.action) ? 'increment' : AREA_KIND[a.area] || a.area,
    good: !/rejected|sent back|not approved|not confirmed|cancelled/i.test(a.action),
  }));
};
// What the HR Admin sent back to HR and is still with HR, newest first.
const returnedList = async (args) => (await collect('returned', args, [])).flat().sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));

// @route GET /api/hr/admin/approvals   What waits for a decision, what is back with HR, and the decisions taken.
const approvals = asyncHandler(async (req, res) => {
  const args = { today: today(), settings: await loadSettings() };
  const [pending, returned, decided] = await Promise.all([collect('approvals', args, []), returnedList(args), decidedList()]);
  res.json({ success: true, pending: pending.flat(), returned, decided });
});

// @route GET /api/hr/admin/team-work   Each HR person's work today.
const teamWork = asyncHandler(async (req, res) => {
  // ?date=YYYY-MM-DD: any day up to today (default today).
  const ops = require('../modules/ops/summary');
  const asked = String(req.query.date || '');
  const day = /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= today() ? asked : today();
  res.json({ success: true, ...(await ops.teamWork({ today: day, settings: await loadSettings() })), isToday: day === today() });
});

// @route GET /api/hr/admin/hiring   Hiring control: requests and their pipelines, spend on posts and ads, offers.
const hiring = asyncHandler(async (req, res) => {
  const { loadAll } = require('../modules/intake/data');
  const R = require('../modules/intake/rules');
  const HrHiringAd = require('../modules/intake/models/HrHiringAd');
  const since = addDays(today(), -90);
  const [{ requests, posts, candidates }, ads, offers] = await Promise.all([loadAll(), HrHiringAd.find({}).sort({ createdAt: -1 }).lean(), HrOffer.find({}).select('status ctc offerDate candidateName role').lean()]);
  const postSpend = posts.reduce((sum, p) => sum + Number(p.cost || 0), 0);
  const adSpend = ads.reduce((sum, a) => sum + Number(a.spend || 0), 0);
  const joined = candidates.filter((c) => c.stage === 'Joined (TRP)').length;
  const recent = offers.filter((o) => (o.offerDate || '') >= since);
  const decided = recent.filter((o) => ['Accepted', 'Declined'].includes(o.status));
  res.json({
    success: true,
    requests: requests.filter((r) => r.status !== 'Cancelled').map((r) => ({
      id: String(r._id), role: r.role, department: r.department, positions: r.positions, filled: r.filled || 0, status: r.status,
      priority: r.priority, neededBy: r.neededBy, raisedByName: r.raisedByName, approvedByName: r.approvedByName, ...R.requestPipeline(r, posts, candidates),
    })),
    spend: { posts: postSpend, ads: adSpend, total: postSpend + adSpend, joined, costPerHire: joined && postSpend + adSpend ? Math.round((postSpend + adSpend) / joined) : null },
    ads: ads.map((a) => ({ id: String(a._id), role: a.role, location: a.location, dailyBudget: a.dailyBudget || 0, spend: a.spend || 0, applicants: a.applicants || 0, status: a.status, start: a.start, createdByName: a.createdByName })),
    channels: R.channelPerformance(posts, candidates),
    offers: {
      open: offers.filter((o) => ['Draft', 'Sent', 'Negotiating'].includes(o.status)).length,
      accepted90: recent.filter((o) => o.status === 'Accepted').length,
      declined90: recent.filter((o) => o.status === 'Declined').length,
      acceptance: decided.length ? Math.round((decided.filter((o) => o.status === 'Accepted').length / decided.length) * 100) : null,
      averageCtc: recent.length ? Math.round(recent.reduce((sum, o) => sum + Number(o.ctc || 0), 0) / recent.length) : null,
    },
    funnel: { active: candidates.filter((c) => !['Joined (TRP)', 'Rejected', 'Dropped'].includes(c.stage)).length, rejected: candidates.filter((c) => c.stage === 'Rejected').length, dropped: candidates.filter((c) => c.stage === 'Dropped').length, joined },
  });
});

module.exports = { approvals, teamWork, hiring, decidedList, returnedList };
