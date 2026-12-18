const mongoose = require('mongoose');

// One person's probation: the 30 / 60 / 90-day reviews, an extension, and the confirmation (by the HR Admin or the
// Super Admin).
const hrProbationSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee', required: true, unique: true },
    extendedUntil: { type: String, default: '' },
    extendedByName: { type: String, trim: true, default: '' },
    reviews: [{
      day: { type: Number, required: true },
      date: { type: String, default: '' },
      rating: { type: Number, min: 1, max: 5, default: null },
      note: { type: String, trim: true, maxlength: 1000, default: '' },
      recommendation: { type: String, enum: ['Confirm', 'Extend', 'Exit', 'Continue'], default: 'Continue' },
      byName: { type: String, trim: true, default: '' },
      at: { type: Date, default: Date.now },
    }],
    outcome: { type: String, enum: ['', 'Confirmed', 'Exited'], default: '' },
    outcomeOn: { type: String, default: '' },
    outcomeByName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_probation' }
);

module.exports = mongoose.models.HrProbation || mongoose.model('HrProbation', hrProbationSchema);
