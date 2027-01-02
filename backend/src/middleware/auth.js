const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { isRetiredRole, retiredRoleMessage } = require('../constants/roles');
const { tokenStillValid, PASSWORD_CHANGED_MESSAGE } = require('../utils/sessionGuard');
const { attachCrmAudit } = require('./crmAudit');
const { actAsOperationAdmin, apiOpenToRole } = require('../constants/platform');
const { salesClosedFor, OFF_MESSAGE: SALES_OFF_MESSAGE } = require('../sales/middleware/salesAccess');

// Verifies the JWT and attaches the logged-in user to req.user
const protect = async (req, res, next) => {
  try {
    let token;
    const authHeader = req.headers.authorization;

    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.split(' ')[1];
    }

    if (!token) {
      return res.status(401).json({ success: false, message: 'Not authorized, no token' });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id);

    if (!user) {
      return res.status(401).json({ success: false, message: 'Not authorized, user not found' });
    }

    if (!user.isActive) {
      return res.status(401).json({ success: false, message: 'Your account has been deactivated. Contact admin.', reason: 'deactivated' });
    }

    // Logged out here because the password was changed (on this or another device).
    if (!tokenStillValid(user, decoded)) {
      return res.status(401).json({ success: false, message: PASSWORD_CHANGED_MESSAGE, reason: 'password_changed' });
    }

    if (isRetiredRole(user.role)) {
      return res.status(403).json({ success: false, message: retiredRoleMessage(user.role) });
    }

    // A person of another business system (HR ...) reaches only that system's API and their own login.
    if (!apiOpenToRole(user.role, req.originalUrl)) {
      return res.status(403).json({ success: false, message: 'This belongs to another business system. Your login does not open it.' });
    }

    // The Sales system hidden by the Super Admin is switched off for the Sales team (their own login stays open).
    if (await salesClosedFor(user, req.originalUrl)) {
      return res.status(403).json({ success: false, reason: 'system_off', message: SALES_OFF_MESSAGE });
    }

    // The Super Admin works inside the Operation system as its Admin (only for this request; the stored role stays).
    req.user = actAsOperationAdmin(user);
    attachCrmAudit(req, res);
    next();
  } catch (error) {
    return res.status(401).json({ success: false, message: 'Not authorized, token failed' });
  }
};

// Restricts a route to specific roles, e.g. authorize('admin'). The Manager passes where the route is open to one of the
// departments the Manager covers (In Transit, Reception, PCC, Sales Team, Medicine Department), never on a DELETE.
// A route open to the Admin only stays the Admin's (settings, configuration) unless it names the Manager.
const { MANAGER_DEPARTMENTS } = require('../constants/roles');
const managerPasses = (req, roles) => req.user?.role === 'manager' && req.method !== 'DELETE' && roles.some((r) => MANAGER_DEPARTMENTS.includes(r));
const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !(roles.includes(req.user.role) || managerPasses(req, roles))) {
      return res.status(403).json({ success: false, message: 'You do not have permission to perform this action' });
    }
    next();
  };
};

module.exports = { protect, authorize };
