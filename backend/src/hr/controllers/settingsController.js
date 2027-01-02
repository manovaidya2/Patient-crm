const HrSettings = require('../models/HrSettings');
const { asyncHandler } = require('../../middleware/errorHandler');
const { viewSettings, readSettings } = require('../utils/settings');
const { permissionsOf } = require('../utils/access');
const { logActivity } = require('../services/activity');
const { loadSettings } = require('../services/people');

// @route GET /api/hr/settings
const getSettings = asyncHandler(async (req, res) => {
  res.json({ success: true, settings: await loadSettings(), can: permissionsOf(req.hr.level) });
});

// @route PUT /api/hr/settings   (HR Admin / Super Admin) Only the parts sent are changed.
const saveSettings = asyncHandler(async (req, res) => {
  const { value, error } = readSettings(req.body, await loadSettings());
  if (error) return res.status(400).json({ success: false, message: error });
  const doc = await HrSettings.findOneAndUpdate(
    { key: 'main' },
    { $set: { ...value, updatedByName: req.user.name || '' } },
    { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }
  ).lean();
  logActivity(req, { area: 'settings', action: 'Settings changed', text: `HR Settings changed: ${Object.keys(value).join(', ')}`, refType: 'settings' });
  res.json({ success: true, settings: viewSettings(doc), can: permissionsOf(req.hr.level) });
});

module.exports = { getSettings, saveSettings };
