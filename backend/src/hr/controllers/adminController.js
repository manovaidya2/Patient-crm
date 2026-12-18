const HrActivity = require('../models/HrActivity');
const HrOffer = require('../models/HrOffer');
const { asyncHandler } = require('../../middleware/errorHandler');
const { collect } = require('../services/journey');
const { loadSettings } = require('../services/people');
const { today, daysBetween } = require('../utils/dates');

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

// @route GET /api/hr/admin/hiring?from=&to=&group=day|week|month   (no "from" = all time)
// Hiring control: the requests and how far each has got (as they stand today), and for the period: money, candidates
// and how far they got, by channel and over time, offers and why candidates were lost.
const hiring = asyncHandler(async (req, res) => {
  const input = require('../utils/input');
  const R = require('../modules/intake/rules');
  const HrRequest = require('../models/HrRequest');
  const HrCandidate = require('../models/HrCandidate');
  const HrJobPost = require('../modules/intake/models/HrJobPost');
  const HrHiringAd = require('../modules/intake/models/HrHiringAd');
  const { channelReport } = require('../modules/intake/channelReport');
  const from = req.query.from ? input.day(req.query.from) : '';
  const to = req.query.to ? input.day(req.query.to) : '';
  if ((req.query.from && !from) || (req.query.to && !to) || (from && to && to < from)) return res.status(400).json({ success: false, message: 'Enter valid dates' });
  const day = today();
  const [requests, posts, candidates, ads, offers] = await Promise.all([
    HrRequest.find({}).sort({ createdAt: -1 }).lean(),
    HrJobPost.find({}).select('request role channel postedOn cost status createdAt').lean(),
    HrCandidate.find({}).select('request post source stage stageAt holdFrom closedReason recruiterName addedByName createdAt stageHistory.at stageHistory.from stageHistory.to').lean(),
    HrHiringAd.find({}).sort({ createdAt: -1 }).lean(),
    HrOffer.find({}).select('status ctc offerDate joiningDate candidateName role notes createdAt').sort({ createdAt: -1 }).lean(),
  ]);
  const report = channelReport({ posts, ads, candidates, from, to: to || '', group: String(req.query.group || 'week'), today: day });
  const inPeriod = (value) => { const d = value || ''; return d >= report.period.from && d <= report.period.to; };
  const live = requests.filter((r) => r.status !== 'Cancelled');
  const open = live.filter((r) => ['Approved', 'Open'].includes(r.status));
  const mine = offers.filter((o) => inPeriod(o.offerDate || today(o.createdAt)));
  const decided = mine.filter((o) => ['Accepted', 'Declined'].includes(o.status));
  const withCtc = mine.filter((o) => Number(o.ctc) > 0);
  res.json({
    success: true,
    report,
    requests: live.map((r) => {
      const left = Math.max(Number(r.positions || 0) - Number(r.filled || 0), 0);
      const since = r.raisedOn || today(r.createdAt);
      const running = ['Planned', 'Approved', 'Open'].includes(r.status);
      return {
        id: String(r._id), role: r.role, department: r.department, positions: r.positions, filled: r.filled || 0, left, status: r.status,
        priority: r.priority, neededBy: r.neededBy, raisedOn: since, raisedByName: r.raisedByName, approvedByName: r.approvedByName,
        daysOpen: running ? Math.max(daysBetween(since, day), 0) : null, overdue: Boolean(running && r.neededBy && r.neededBy < day),
        cost: posts.filter((p) => R.idOf(p.request) === String(r._id)).reduce((sum, p) => sum + Number(p.cost || 0), 0),
        ...R.requestPipeline(r, posts, candidates),
      };
    }),
    positions: {
      open: open.reduce((sum, r) => sum + Math.max(Number(r.positions || 0) - Number(r.filled || 0), 0), 0), openRequests: open.length,
      waiting: live.filter((r) => r.status === 'Planned').length, filled: live.reduce((sum, r) => sum + Number(r.filled || 0), 0),
      overdue: live.filter((r) => ['Planned', 'Approved', 'Open'].includes(r.status) && r.neededBy && r.neededBy < day).length,
    },
    ads: ads.map((a) => ({ id: String(a._id), role: a.role, location: a.location, dailyBudget: a.dailyBudget || 0, spend: a.spend || 0, applicants: a.applicants || 0, status: a.status, start: a.start, createdByName: a.createdByName })),
    offers: {
      total: mine.length,
      byStatus: ['Draft', 'Sent', 'Negotiating', 'Accepted', 'Declined', 'Withdrawn'].map((status) => ({ status, count: mine.filter((o) => o.status === status).length })),
      acceptance: decided.length ? Math.round((decided.filter((o) => o.status === 'Accepted').length / decided.length) * 100) : null,
      averageCtc: withCtc.length ? Math.round(withCtc.reduce((sum, o) => sum + Number(o.ctc), 0) / withCtc.length) : null,
      // Offers still waiting for an answer or for the joining day, whenever they were made.
      open: offers.filter((o) => ['Draft', 'Sent', 'Negotiating'].includes(o.status)).slice(0, 30).map((o) => ({ id: String(o._id), candidateName: o.candidateName, role: o.role, ctc: o.ctc || 0, offerDate: o.offerDate, joiningDate: o.joiningDate, status: o.status })),
      declined: mine.filter((o) => ['Declined', 'Withdrawn'].includes(o.status)).slice(0, 30).map((o) => ({ id: String(o._id), candidateName: o.candidateName, role: o.role, status: o.status, reason: o.notes || '' })),
    },
  });
});

module.exports = { approvals, teamWork, hiring, decidedList, returnedList };
