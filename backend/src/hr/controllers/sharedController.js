const { asyncHandler } = require('../../middleware/errorHandler');
const { journeyCounts, stepsOf, collect } = require('../services/journey');
const { loadSettings, workingPeople } = require('../services/people');
const { isHrAdminLevel } = require('../utils/access');
const { today } = require('../utils/dates');
const live = require('../services/live');

// @route GET /api/hr/journey/:kind   kind = hire | people
const journey = asyncHandler(async (req, res) => {
  const settings = await loadSettings();
  const args = { today: today(), settings };
  const [counts, people] = await Promise.all([journeyCounts(args), workingPeople(settings)]);
  const peopleCounts = { active: people.length, docsPending: people.filter((p) => p.documentsPending > 0).length };
  res.json({ success: true, ...stepsOf(req.params.kind === 'hire' ? 'hire' : 'people', counts, peopleCounts) });
});

// @route GET /api/hr/approvals   (HR Admin / Super Admin) everything waiting for their approval, from every module.
const approvals = asyncHandler(async (req, res) => {
  if (!isHrAdminLevel(req.hr.level)) return res.json({ success: true, approvals: [] });
  const lists = await collect('approvals', { today: today(), settings: await loadSettings() }, []);
  res.json({ success: true, approvals: lists.flat() });
});

// @route GET /api/hr/inbox   HR's work due today, from every module.
const inbox = asyncHandler(async (req, res) => {
  const lists = await collect('inbox', { today: today(), settings: await loadSettings(), level: req.hr.level }, []);
  const order = { bad: 0, warn: 1, info: 2 };
  res.json({ success: true, items: lists.flat().sort((a, b) => (order[a.tone] ?? 3) - (order[b.tone] ?? 3)) });
});

// @route GET /api/hr/nav-counts   The orange counts of the HR menu: what waits for THIS login, by page.
//   HR Admin / Super Admin: { approvals } = everything waiting for their approval (every module).
//   HR login: { 'my-requests': sent back or rejected by the HR Admin, 'my-day': open assigned tasks, attendance: leave requests waiting,
//               exits: resignations to acknowledge, grievances: open cases, offers: candidates in the final round or at
//               the offer, onboarding: people on probation or joined without a login }.
// A module gives a number, or { n, hint } when the count is made of parts (the hint shows on the badge).
// The admin count needs every module's approval list, so it is kept until something in HR changes (live.stamp),
// at most 30 seconds.
let kept = { stamp: -1, at: 0, value: 0 };
const navCounts = asyncHandler(async (req, res) => {
  const admin = isHrAdminLevel(req.hr.level);
  const args = { today: today(), settings: await loadSettings(), level: req.hr.level, userId: String(req.user._id) };
  let counts = {};
  const hints = {};
  if (admin) {
    if (kept.stamp !== live.stamp() || Date.now() - kept.at > 30000) kept = { stamp: live.stamp(), at: Date.now(), value: (await collect('approvals', args, [])).flat().length };
    counts = { approvals: kept.value };
  } else {
    const [byPage, back] = await Promise.all([collect('navCounts', args, {}), collect('returned', args, [])]);
    // My Requests: what the HR Admin sent back for changes or rejected.
    counts = { 'my-requests': back.flat().length };
    Object.entries(Object.assign({}, ...byPage)).forEach(([page, value]) => {
      const n = Number(value && typeof value === 'object' ? value.n : value) || 0;
      counts[page] = n;
      if (n > 0 && value && typeof value === 'object' && value.hint) hints[page] = value.hint;
    });
  }
  res.json({ success: true, side: admin ? 'admin' : 'hr', counts: Object.fromEntries(Object.entries(counts).filter(([, n]) => Number(n) > 0)), hints });
});

// @route GET /api/hr/my-requests   HR's side of the approvals: what came back from the HR Admin (changes asked,
// rejected), what still waits for the HR Admin, and the decisions taken.
const myRequests = asyncHandler(async (req, res) => {
  const { decidedList, returnedList } = require('./adminController');
  const args = { today: today(), settings: await loadSettings() };
  const [waiting, returned, decided] = await Promise.all([collect('approvals', args, []), returnedList(args), decidedList()]);
  // HR reads the waiting list; only the HR Admin decides (no approve / reject paths here).
  const open = waiting.flat().map(({ kind, id, title, detail, link }) => ({ kind, id, title, detail, link }));
  res.json({ success: true, returned, waiting: open, decided: decided.slice(0, 60) });
});

module.exports = { journey, approvals, inbox, navCounts, myRequests };
