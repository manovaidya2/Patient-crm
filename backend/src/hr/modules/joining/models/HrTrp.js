const mongoose = require('mongoose');

// A Training and Review Period: the scorecard ratings and the decision (Select / Extend / Not selected).
const hrTrpSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee', required: true },
    start: { type: String, default: '' },
    ratings: [{ _id: false, key: { type: String, required: true }, rating: { type: Number, min: 1, max: 5, required: true } }],
    notes: { type: String, trim: true, maxlength: 1000, default: '' },
    decision: { type: String, enum: ['', 'Select', 'Extend', 'Not selected'], default: '' },
    decidedOn: { type: String, default: '' },
    decidedByName: { type: String, trim: true, default: '' },
    decisionNote: { type: String, trim: true, maxlength: 1000, default: '' },
    // The score and suggestion when the decision was taken (kept even if the criteria change later).
    pctAtDecision: { type: Number, default: null },
    suggestionAtDecision: { type: String, default: '' },
    startedByName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_trp' }
);
hrTrpSchema.index({ employee: 1, createdAt: -1 });

module.exports = mongoose.models.HrTrp || mongoose.model('HrTrp', hrTrpSchema);
