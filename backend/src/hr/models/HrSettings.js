const mongoose = require('mongoose');

// The office rules HR works with: one record (key 'main'). Until it is saved the first time, the defaults in
// utils/settings.js apply.
const hrSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: 'main' },
    shiftStart: { type: String, default: '10:00' },
    shiftEnd: { type: String, default: '19:00' },
    // Minutes after the start time that still count as on time.
    graceMinutes: { type: Number, min: 0, max: 120, default: 10 },
    // The office's weekly off (0 = Sunday ... 6 = Saturday). The clinic is closed on Wednesday.
    weeklyOff: { type: Number, min: 0, max: 6, default: 3 },
    probationDays: { type: Number, min: 0, max: 365, default: 90 },
    departments: [{ type: String, trim: true }],
    holidays: [{ _id: false, date: { type: String, required: true }, name: { type: String, trim: true, required: true } }],
    updatedByName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_settings' }
);

module.exports = mongoose.model('HrSettings', hrSettingsSchema);
