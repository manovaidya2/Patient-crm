const BusinessSystem = require('../../models/BusinessSystem');
const { SALES_SYSTEM_KEY, SALES_ROLE_LIST, SALES_LEVELS } = require('../constants');
const { salesLevelOf } = require('../utils/access');

// Sales was part of Operation and its people were already working, so the Sales system is ON unless the Super Admin
// hides it in Business Systems (HR is the other way round: off until it is added). Hidden = switched off for the Sales
// team; the Super Admin can always open it. Looked up at most every 20 seconds.
const CHECK_EVERY_MS = 20000;
const OFF_MESSAGE = 'The Sales system is switched off. Ask the Super Admin to switch it on.';
let state = { at: 0, on: true, added: false, name: 'Sales' };
const readState = (doc) => ({ at: Date.now(), on: !doc || doc.isActive !== false, added: Boolean(doc), name: doc?.name || 'Sales' });
const salesSystemState = async () => {
  if (Date.now() - state.at < CHECK_EVERY_MS) return state;
  try {
    state = readState(await BusinessSystem.findOne({ key: SALES_SYSTEM_KEY }).select('name isActive').lean());
  } catch {
    // The database did not answer: keep what was last known (a Sales login is never locked out by a slow read).
    state = { ...state, at: Date.now() };
  }
  return state;
};
// After the Super Admin shows or hides the system, the next request reads it again.
const forgetSalesState = () => { state = { ...state, at: 0 }; };

// For `protect`: true when this login is a Sales login and Sales is switched off. Their own login (/api/auth) stays
// open, so they can sign in and read why nothing else opens.
const salesClosedFor = async (user, url) => {
  if (!user || !SALES_ROLE_LIST.includes(user.role)) return false;
  const path = String(url || '').split('?')[0];
  if (path === '/api/auth' || path.startsWith('/api/auth/')) return false;
  return !(await salesSystemState()).on;
};

// Use after protect. Sets req.sales = { level, system }.
const salesAccess = async (req, res, next) => {
  try {
    const level = salesLevelOf(req.user);
    if (!level) return res.status(403).json({ success: false, message: 'The Sales system is open to the Super Admin and the Sales team only' });
    req.sales = { level, system: await salesSystemState() };
    next();
  } catch (error) { next(error); }
};

// The Super Admin only (the Sales logins and the system's settings).
const salesOwnerOnly = (req, res, next) => {
  if (req.sales?.level !== SALES_LEVELS.OWNER) return res.status(403).json({ success: false, message: 'Only the Super Admin can do this' });
  next();
};

module.exports = { salesAccess, salesOwnerOnly, salesSystemState, salesClosedFor, forgetSalesState, readState, OFF_MESSAGE };
