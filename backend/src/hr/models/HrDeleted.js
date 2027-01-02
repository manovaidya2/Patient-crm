const mongoose = require('mongoose');

// A record the HR Admin deleted. The whole record (and what was deleted with it) is kept here, so nothing is lost and
// it can be put back from Admin panel > Deleted records.
const hrDeletedSchema = new mongoose.Schema(
  {
    kind: { type: String, required: true },
    kindLabel: { type: String, default: '' },
    title: { type: String, default: '' },
    refId: { type: String, required: true },
    collectionName: { type: String, required: true },
    doc: { type: mongoose.Schema.Types.Mixed, required: true },
    // Records deleted together with it (a candidate's interviews, scorecards and offers).
    children: [{ _id: false, collectionName: String, label: String, docs: [mongoose.Schema.Types.Mixed] }],
    // What went with it, as words ("2 interviews").
    also: [{ type: String }],
    reason: { type: String, trim: true, maxlength: 500, default: '' },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    byName: { type: String, default: '' },
    restoredAt: { type: Date, default: null },
    restoredByName: { type: String, default: '' },
  },
  { timestamps: true, collection: 'hr_deleted', minimize: false }
);
hrDeletedSchema.index({ restoredAt: 1, createdAt: -1 });

module.exports = mongoose.models.HrDeleted || mongoose.model('HrDeleted', hrDeletedSchema);
