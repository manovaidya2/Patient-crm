// Small helpers shared by the joining controllers.
const mongoose = require('mongoose');
const { ensureProfile } = require('../../../services/people');

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const validId = (id) => mongoose.isValidObjectId(id);

// The HR record of the person in the address / body (made now for a login HR never saved anything for).
const profileOf = async (id, req) => (validId(id) ? ensureProfile(id, req) : null);

// Adds a line to the person's HR change history and saves.
const stampHistory = (profile, req, changes) => {
  profile.history.push({ at: new Date(), by: req.user._id, byName: req.user.name || '', changes });
  profile.updatedByName = req.user.name || '';
};

module.exports = { fail, validId, profileOf, stampHistory };
