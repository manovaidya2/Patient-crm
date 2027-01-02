const mongoose = require('mongoose');

// A performance concern (average score under 60) the HR Admin looked at and decided not to act on this month, so it
// leaves the approvals list until next month.
const hrPerfDecisionSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee', required: true },
    kind: { type: String, enum: ['pip_concern', 'increment_review'], required: true },
    month: { type: String, required: true },
    note: { type: String, trim: true, maxlength: 500, default: '' },
    byName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_perf_decisions' }
);
hrPerfDecisionSchema.index({ employee: 1, kind: 1, month: 1 }, { unique: true });

module.exports = mongoose.models.HrPerfDecision || mongoose.model('HrPerfDecision', hrPerfDecisionSchema);
