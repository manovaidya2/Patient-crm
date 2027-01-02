const mongoose = require('mongoose');

// A work-from-home day, marked by HR for one person (asked 2026-12-17: "agar koi work from home hain to hr mark kare
// work from home jis jis din wo jaaye"). On such a day Start day / End day work from any network.
const hrWfhSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee', required: true },
    employeeName: { type: String, trim: true, default: '' },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    note: { type: String, trim: true, maxlength: 300, default: '' },
    byName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_wfh' }
);
hrWfhSchema.index({ employee: 1, date: 1 }, { unique: true });
hrWfhSchema.index({ date: 1 });

module.exports = mongoose.models.HrWfh || mongoose.model('HrWfh', hrWfhSchema);
