// Live updates for the HR system over the app's socket (socket.io, the `io` kept on the express app). Every login is
// already in its own room (`enquiry:user:<id>`, realtime/salesSheetSocket.js), so "the HR team" = the rooms of the
// HR Admin, the HR logins and the Super Admin. One small event, `hr:changed`, says that something in HR changed;
// the pages and the sidebar counts read again when they hear it. Nothing here can fail the request it belongs to.
const User = require('../../models/User');
const { HR_ROLE_LIST } = require('../constants');

// Counted up at every change: the sidebar counts kept for a few seconds are thrown away when it moves.
let version = 0;
const stamp = () => version;

let team = { at: 0, ids: [] };
const audience = async () => {
  if (Date.now() - team.at > 60000) {
    const users = await User.find({ role: { $in: [...HR_ROLE_LIST, 'superadmin'] }, isActive: { $ne: false } }).select('_id').lean();
    team = { at: Date.now(), ids: users.map((u) => String(u._id)) };
  }
  return team.ids;
};

// Changes that come together (one save can log several lines) go out as one event.
let batch = null;
const hrChanged = (req, { area = '', action = '' } = {}) => {
  version += 1;
  const io = req?.app?.get?.('io');
  if (!io) return;
  if (batch) { batch.areas.add(area); return; }
  batch = { areas: new Set([area]), action, by: req.user?._id ? String(req.user._id) : '' };
  setTimeout(async () => {
    const sent = batch; batch = null;
    try {
      const payload = { areas: [...sent.areas].filter(Boolean), action: sent.action, by: sent.by, at: Date.now() };
      (await audience()).forEach((id) => io.to(`enquiry:user:${id}`).emit('hr:changed', payload));
    } catch (error) { console.error('HR live update could not be sent:', error.message); }
  }, 200);
};

module.exports = { hrChanged, stamp };
