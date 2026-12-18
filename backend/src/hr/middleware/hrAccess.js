const BusinessSystem = require('../../models/BusinessSystem');
const { HR_SYSTEM_KEY, HR_LEVELS } = require('../constants');
const { hrLevelOf, isHrAdminLevel } = require('../utils/access');

// The Super Admin switches HR on by adding it in Business Systems, and off by hiding it there. While it is off the
// HR team cannot work in it; the Super Admin always can. Looked up at most every 20 seconds.
const CHECK_EVERY_MS = 20000;
let state = { at: 0, on: false, name: 'HR' };
const hrSystemState = async () => {
  if (Date.now() - state.at < CHECK_EVERY_MS) return state;
  const doc = await BusinessSystem.findOne({ key: HR_SYSTEM_KEY }).select('name isActive').lean();
  state = { at: Date.now(), on: Boolean(doc && doc.isActive !== false), added: Boolean(doc), name: doc?.name || 'HR' };
  return state;
};

// Use after protect. Sets req.hr = { level, system }.
const hrAccess = async (req, res, next) => {
  try {
    const level = hrLevelOf(req.user);
    if (!level) return res.status(403).json({ success: false, message: 'The HR system is open to the Super Admin and the HR team only' });
    const system = await hrSystemState();
    if (level !== HR_LEVELS.OWNER && !system.on) {
      return res.status(403).json({ success: false, reason: 'system_off', message: 'The HR system is switched off. Ask the Super Admin to switch it on.' });
    }
    req.hr = { level, system };
    next();
  } catch (error) { next(error); }
};

// The HR Admin and the Super Admin (not the HR role).
const hrAdminOnly = (req, res, next) => {
  if (!isHrAdminLevel(req.hr?.level)) return res.status(403).json({ success: false, message: 'Only the HR Admin or the Super Admin can do this' });
  next();
};

module.exports = { hrAccess, hrAdminOnly, hrSystemState };
