const mongoose = require('mongoose');
const { asyncHandler } = require('../../../../middleware/errorHandler');
const HrActivity = require('../../../models/HrActivity');
const input = require('../../../utils/input');
const { today: todayOf, addDays } = require('../../../utils/dates');

const PAGE_SIZE = 50;
const LEVEL_NAMES = { owner: 'Super Admin', admin: 'HR Admin', staff: 'HR' };
// From a calendar day (clinic time) to the moment it starts / ends.
const startOf = (day) => new Date(`${day}T00:00:00+05:30`);
const endOf = (day) => new Date(`${day}T23:59:59.999+05:30`);

// @route GET /api/hr/ops/activity?area&by&from&to&page   (HR Admin / Super Admin) Newest first.
const list = asyncHandler(async (req, res) => {
  const filter = {};
  const area = input.text(req.query.area, 40);
  if (area) filter.area = area;
  if (req.query.by && mongoose.isValidObjectId(req.query.by)) filter.by = req.query.by;
  const from = input.day(req.query.from);
  const to = input.day(req.query.to);
  if (from === undefined || to === undefined) return res.status(400).json({ success: false, message: 'Enter valid dates' });
  if (from || to) filter.at = { ...(from ? { $gte: startOf(from) } : {}), ...(to ? { $lte: endOf(to) } : {}) };
  const page = Math.max(1, Math.min(1000, Number.parseInt(req.query.page, 10) || 1));
  const weekAgo = startOf(addDays(todayOf(), -6));
  const [items, total, areas, people, contribution] = await Promise.all([
    HrActivity.find(filter).sort({ at: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).lean(),
    HrActivity.countDocuments(filter),
    HrActivity.distinct('area'),
    HrActivity.aggregate([{ $match: { by: { $ne: null } } }, { $group: { _id: '$by', name: { $last: '$byName' } } }, { $sort: { name: 1 } }]),
    HrActivity.aggregate([{ $match: { at: { $gte: weekAgo } } }, { $group: { _id: '$by', name: { $last: '$byName' }, level: { $last: '$byLevel' }, count: { $sum: 1 }, areas: { $addToSet: '$area' } } }, { $sort: { count: -1 } }]),
  ]);
  res.json({
    success: true, page, pageSize: PAGE_SIZE, total, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    items: items.map((a) => ({ id: String(a._id), at: a.at, byName: a.byName, byLevel: LEVEL_NAMES[a.byLevel] || '', area: a.area, action: a.action, text: a.text, refType: a.refType, refId: a.refId })),
    areas: areas.filter(Boolean).sort(), people: people.map((p) => ({ id: String(p._id), name: p.name })),
    contribution: contribution.map((c) => ({ id: String(c._id), name: c.name || 'Unknown', level: LEVEL_NAMES[c.level] || '', count: c.count, areas: c.areas.filter(Boolean).length })),
  });
});

module.exports = { list };
