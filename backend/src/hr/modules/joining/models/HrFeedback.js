const mongoose = require('mongoose');

// Feedback given to a person (praise, coaching, improvement, warning).
const hrFeedbackSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee', required: true },
    date: { type: String, required: true },
    fromName: { type: String, trim: true, maxlength: 100, default: '' },
    type: { type: String, enum: ['Praise', 'Coaching', 'Improve', 'Warning'], default: 'Coaching' },
    rating: { type: Number, min: 1, max: 5, default: null },
    keepDoing: { type: String, trim: true, maxlength: 1000, default: '' },
    improve: { type: String, trim: true, maxlength: 1000, default: '' },
    action: { type: String, trim: true, maxlength: 1000, default: '' },
    byName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_feedback' }
);
hrFeedbackSchema.index({ employee: 1, date: -1 });

module.exports = mongoose.models.HrFeedback || mongoose.model('HrFeedback', hrFeedbackSchema);
