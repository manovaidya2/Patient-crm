const mongoose = require('mongoose');

// A performance improvement plan with its weekly check-ins.
const hrPipSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee', required: true },
    start: { type: String, required: true },
    days: { type: Number, min: 1, max: 365, default: 30 },
    reason: { type: String, trim: true, maxlength: 1000, default: '' },
    goals: [{ type: String, trim: true, maxlength: 300 }],
    supervisor: { type: String, trim: true, maxlength: 100, default: '' },
    status: { type: String, enum: ['Active', 'Extended', 'Passed', 'Failed'], default: 'Active' },
    outcome: { type: String, trim: true, maxlength: 1000, default: '' },
    checkins: [{
      date: { type: String, required: true },
      progress: { type: String, trim: true, maxlength: 1000, default: '' },
      rating: { type: Number, min: 1, max: 5, default: null },
      next: { type: String, trim: true, maxlength: 500, default: '' },
      byName: { type: String, trim: true, default: '' },
      at: { type: Date, default: Date.now },
    }],
    startedByName: { type: String, trim: true, default: '' },
    updatedByName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_pips' }
);
hrPipSchema.index({ employee: 1, status: 1 });

module.exports = mongoose.models.HrPip || mongoose.model('HrPip', hrPipSchema);
