const mongoose = require('mongoose');

// A month's payroll: Draft -> Verified (HR) -> Approved (HR Admin / Super Admin) -> Paid. From Approved on, the
// month is frozen: `lines` keeps the figures as approved, and attendance of that month cannot change until the
// HR Admin reopens it (back to Draft).
const hrPayRunSchema = new mongoose.Schema(
  {
    month: { type: String, required: true, unique: true, match: /^\d{4}-\d{2}$/ },
    status: { type: String, enum: ['Draft', 'Verified', 'Approved', 'Paid'], default: 'Draft' },
    // Per person, typed by HR: bonus, penalty, TDS and (null = automatic) the advance recovery.
    adjustments: [{
      _id: false,
      employee: { type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee', required: true },
      bonus: { type: Number, min: 0, default: 0 },
      penalty: { type: Number, min: 0, default: 0 },
      tds: { type: Number, min: 0, default: 0 },
      advance: { type: Number, min: 0, default: null },
      note: { type: String, trim: true, maxlength: 200, default: '' },
    }],
    lines: { type: [mongoose.Schema.Types.Mixed], default: [] },
    totals: { type: mongoose.Schema.Types.Mixed, default: null },
    history: [{ _id: false, at: { type: Date, default: Date.now }, byName: String, from: String, to: String, note: String }],
  },
  { timestamps: true, collection: 'hr_pay_runs' }
);

module.exports = mongoose.models.HrPayRun || mongoose.model('HrPayRun', hrPayRunSchema);
