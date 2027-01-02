const mongoose = require('mongoose');

// One logged KPI value (a day's figure, or a week's / month's total).
const hrKpiEntrySchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee', required: true },
    kpiKey: { type: String, required: true },
    kpiName: { type: String, trim: true, default: '' },
    date: { type: String, required: true },
    value: { type: Number, required: true },
    note: { type: String, trim: true, maxlength: 300, default: '' },
    byName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_kpi_entries' }
);
hrKpiEntrySchema.index({ employee: 1, date: 1 });

module.exports = mongoose.models.HrKpiEntry || mongoose.model('HrKpiEntry', hrKpiEntrySchema);
