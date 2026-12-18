const mongoose = require('mongoose');

// A salary advance, recovered month by month in payroll. Each approved pay run records what it recovered, so the
// balance runs down; the advance closes itself when nothing is owed.
const hrAdvanceSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee', required: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    amount: { type: Number, min: 1, required: true },
    recoveryPerMonth: { type: Number, min: 0, required: true },
    reason: { type: String, trim: true, maxlength: 300, default: '' },
    status: { type: String, enum: ['Active', 'Closed'], default: 'Active' },
    recoveries: [{ _id: false, month: String, amount: Number }],
    byName: { type: String, trim: true, default: '' },
    updatedByName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_advances' }
);
hrAdvanceSchema.index({ employee: 1 });

module.exports = mongoose.models.HrAdvance || mongoose.model('HrAdvance', hrAdvanceSchema);
