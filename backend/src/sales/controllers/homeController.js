const User = require('../../models/User');
const { asyncHandler } = require('../../middleware/errorHandler');
const { SALES_ROLE_LIST, SALES_LEVELS } = require('../constants');
const { permissionsOf } = require('../utils/access');

const systemView = (system) => ({ on: system.on, added: system.added, name: system.name });

// @route GET /api/sales/me   Who the signed-in person is inside Sales, and whether Sales is switched on.
const me = asyncHandler(async (req, res) => {
  res.json({ success: true, level: req.sales.level, can: permissionsOf(req.sales.level), system: systemView(req.sales.system) });
});

// @route GET /api/sales/overview   (Super Admin) The Sales home: the team in numbers.
const overview = asyncHandler(async (req, res) => {
  if (req.sales.level !== SALES_LEVELS.OWNER) return res.status(403).json({ success: false, message: 'Only the Super Admin can open the Sales home' });
  const [active, off] = await Promise.all([
    User.countDocuments({ role: { $in: SALES_ROLE_LIST }, isActive: { $ne: false } }),
    User.countDocuments({ role: { $in: SALES_ROLE_LIST }, isActive: false }),
  ]);
  res.json({ success: true, system: systemView(req.sales.system), team: { active, off } });
});

module.exports = { me, overview };
