const HrActivity = require('../models/HrActivity');
const { hrChanged } = require('./live');

// Writes one line to the HR Activity Log. Never fails the request it belongs to.
// logActivity(req, { area: 'candidates', action: 'Stage changed', text: 'Asha moved to Round 2 (Role)', refType: 'candidate', refId })
const logActivity = (req, { area = '', action = '', text = '', refType = '', refId = '' } = {}) => {
  // Tell the open HR panels that something changed (sidebar counts and lists read again, with no page refresh).
  hrChanged(req, { area, action });
  return write(req, { area, action, text, refType, refId });
};
const write = (req, { area, action, text, refType, refId }) => HrActivity.create({
  by: req.user?._id || null, byName: req.user?.name || '', byLevel: req.hr?.level || '',
  area, action, text: String(text).slice(0, 500), refType, refId: refId ? String(refId) : '',
}).catch((error) => console.error('HR activity could not be saved:', error.message));

module.exports = { logActivity };
