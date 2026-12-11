const mongoose = require('mongoose');

const { Schema } = mongoose;
const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);

// KRAs and KPIs of the HR team, per level (staff = HR, admin = HR Admin). Switched off instead of deleted.
const HrKra = model('HrOpsKra', new Schema({
  key: { type: String, trim: true, default: '' },
  level: { type: String, enum: ['staff', 'admin'], required: true },
  name: { type: String, trim: true, required: true, maxlength: 100 },
  weight: { type: Number, min: 0, max: 100, default: 20 },
  order: { type: Number, default: 0 },
  active: { type: Boolean, default: true },
}, { timestamps: true, collection: 'hr_ops_kras' }).index({ key: 1 }, { unique: true, partialFilterExpression: { key: { $gt: '' } } }));

const HrKpi = model('HrOpsKpi', new Schema({
  key: { type: String, trim: true, default: '' },
  kra: { type: Schema.Types.ObjectId, ref: 'HrOpsKra', required: true },
  name: { type: String, trim: true, required: true, maxlength: 120 },
  source: { type: String, trim: true, default: 'manual' }, // 'manual' or a KPI source key
  kind: { type: String, enum: ['sum', 'avg'], default: 'avg' },
  dir: { type: String, enum: ['up', 'down'], default: 'up' },
  target: { type: Number, min: 0, default: 0 },
  per: { type: String, enum: ['d', 'w', 'm'], default: 'd' },
  unit: { type: String, trim: true, maxlength: 20, default: '' },
  weight: { type: Number, min: 0, max: 10, default: 1 },
  order: { type: Number, default: 0 },
  active: { type: Boolean, default: true },
}, { timestamps: true, collection: 'hr_ops_kpis' }).index({ key: 1 }, { unique: true, partialFilterExpression: { key: { $gt: '' } } }));

// A value typed for a manual KPI (for one person, one day).
const HrKpiEntry = model('HrOpsKpiEntry', new Schema({
  kpi: { type: Schema.Types.ObjectId, ref: 'HrOpsKpi', required: true },
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  day: { type: String, required: true },
  value: { type: Number, required: true },
  note: { type: String, trim: true, maxlength: 300, default: '' },
  byName: { type: String, trim: true, default: '' },
  removed: { type: Boolean, default: false },
  removedByName: { type: String, trim: true, default: '' },
}, { timestamps: true, collection: 'hr_ops_kpi_entries' }).index({ kpi: 1, user: 1, day: 1 }));

// A review of someone in the HR team, with the scores of the time it was recorded.
const HrReview = model('HrOpsReview', new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  userName: { type: String, trim: true, default: '' },
  type: { type: String, enum: ['weekly', 'monthly', 'quarterly'], default: 'monthly' },
  date: { type: String, required: true },
  rating: { type: Number, min: 1, max: 5, default: 3 },
  decision: { type: String, trim: true, default: 'Continue' },
  wentWell: { type: String, trim: true, maxlength: 1500, default: '' },
  gaps: { type: String, trim: true, maxlength: 1500, default: '' },
  notes: { type: String, trim: true, maxlength: 1500, default: '' },
  nextDate: { type: String, default: '' },
  snapshot: { overall: Number, checklist: Number, kpi: Number },
  byName: { type: String, trim: true, default: '' },
}, { timestamps: true, collection: 'hr_ops_reviews' }).index({ user: 1, date: -1 }));

module.exports = { HrKra, HrKpi, HrKpiEntry, HrReview };
