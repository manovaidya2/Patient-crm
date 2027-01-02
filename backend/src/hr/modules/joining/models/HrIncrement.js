const mongoose = require('mongoose');

// A salary change proposed by HR and decided by the HR Admin or the Super Admin. Approving it changes the pay on the
// person's HR record.
const hrIncrementSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee', required: true },
    fromCtc: { type: Number, min: 0, default: 0 },
    toCtc: { type: Number, min: 0, required: true },
    effectiveFrom: { type: String, required: true },
    reason: { type: String, trim: true, maxlength: 1000, default: '' },
    scoreAtProposal: { type: Number, default: null },
    status: { type: String, enum: ['Proposed', 'Approved', 'Rejected'], default: 'Proposed' },
    proposedByName: { type: String, trim: true, default: '' },
    decidedByName: { type: String, trim: true, default: '' },
    decidedAt: { type: Date, default: null },
    decisionNote: { type: String, trim: true, maxlength: 500, default: '' },
  },
  { timestamps: true, collection: 'hr_increments' }
);
hrIncrementSchema.index({ employee: 1, status: 1 });

module.exports = mongoose.models.HrIncrement || mongoose.model('HrIncrement', hrIncrementSchema);
