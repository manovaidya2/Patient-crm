const mongoose = require('mongoose');

// The HR Activity Log: one line per thing done in HR, in plain words ("Moved Asha to Round 2").
const hrActivitySchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    byName: { type: String, trim: true, default: '' },
    byLevel: { type: String, trim: true, default: '' },
    // The page it happened on (route key: hiring, candidates, attendance ...).
    area: { type: String, trim: true, default: '' },
    action: { type: String, trim: true, default: '' },
    text: { type: String, trim: true, maxlength: 500, default: '' },
    // What it was about (so the log can link to it).
    refType: { type: String, trim: true, default: '' },
    refId: { type: String, trim: true, default: '' },
  },
  { collection: 'hr_activity' }
);
hrActivitySchema.index({ at: -1 });
hrActivitySchema.index({ area: 1, at: -1 });

module.exports = mongoose.models.HrActivity || mongoose.model('HrActivity', hrActivitySchema);
