const mongoose = require('mongoose');

// Incentive rules (per role family and metric, in slabs) and the monthly entries they are applied to.
const ruleSchema = new mongoose.Schema(
  {
    roleFamily: { type: String, trim: true, required: true },
    metric: { type: String, trim: true, required: true, maxlength: 80 },
    from: { type: Number, min: 0, default: 1 },
    to: { type: Number, min: 0, default: 999 },
    payout: { type: String, enum: ['Per unit', 'Fixed amount', 'Percent of value'], default: 'Per unit' },
    value: { type: Number, min: 0, default: 0 },
    active: { type: Boolean, default: true },
    updatedByName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_incentive_rules' }
);
const entrySchema = new mongoose.Schema(
  {
    month: { type: String, required: true, match: /^\d{4}-\d{2}$/ },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee', required: true },
    metric: { type: String, trim: true, required: true, maxlength: 80 },
    achieved: { type: Number, min: 0, default: 0 },
    note: { type: String, trim: true, maxlength: 300, default: '' },
    byName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_incentive_entries' }
);
entrySchema.index({ month: 1, employee: 1 });

const HrIncentiveRule = mongoose.models.HrIncentiveRule || mongoose.model('HrIncentiveRule', ruleSchema);
const HrIncentiveEntry = mongoose.models.HrIncentiveEntry || mongoose.model('HrIncentiveEntry', entrySchema);
module.exports = { HrIncentiveRule, HrIncentiveEntry };
