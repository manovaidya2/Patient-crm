const { isSuperAdmin } = require('../constants/platform');

// Use after protect: only the Super Admin passes (not the Operation Admin or the Manager).
const requireSuperAdmin = (req, res, next) => {
  if (!isSuperAdmin(req.user)) {
    return res.status(403).json({ success: false, message: 'Only the Super Admin can do this' });
  }
  next();
};

module.exports = { requireSuperAdmin };
