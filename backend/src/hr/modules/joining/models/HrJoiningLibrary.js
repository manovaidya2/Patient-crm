const mongoose = require('mongoose');

// The joining module's editable lists (one record, key 'main'): onboarding checklist, TRP criteria and "not selected"
// grounds, the skills of the skills matrix, and the KPI library. Made from defaults.js on first use.
const ref = { type: String, trim: true, required: true };
const hrJoiningLibrarySchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: 'main' },
    onbItems: [{ _id: false, key: ref, phase: { type: String, trim: true, default: '' }, task: ref, owner: { type: String, enum: ['hr', 'mgr'], default: 'hr' } }],
    trpCrit: [{ _id: false, key: ref, name: ref, weight: { type: Number, min: 0.5, max: 10, default: 1 }, critical: { type: Boolean, default: false } }],
    trpNot: [{ type: String, trim: true }],
    skills: [{ type: String, trim: true }],
    kpis: [{
      _id: false,
      key: ref,
      family: { type: String, trim: true, default: 'other' },
      name: ref,
      kind: { type: String, enum: ['avg', 'sum'], default: 'avg' },
      target: { type: Number, default: 0 },
      unit: { type: String, trim: true, default: '' },
      per: { type: String, enum: ['d', 'w', 'm'], default: 'm' },
      better: { type: String, enum: ['higher', 'lower'], default: 'higher' },
      weight: { type: Number, min: 0, max: 10, default: 1 },
    }],
    updatedByName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_joining_library' }
);

module.exports = mongoose.models.HrJoiningLibrary || mongoose.model('HrJoiningLibrary', hrJoiningLibrarySchema);
