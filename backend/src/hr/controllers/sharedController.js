const { asyncHandler } = require('../../middleware/errorHandler');
const { journeyCounts, stepsOf, collect } = require('../services/journey');
const { loadSettings, workingPeople } = require('../services/people');
const { isHrAdminLevel } = require('../utils/access');
const { today } = require('../utils/dates');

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

module.exports = { journey, approvals, inbox };
