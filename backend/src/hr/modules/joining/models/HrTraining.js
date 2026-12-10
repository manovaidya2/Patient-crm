const mongoose = require('mongoose');

// A training session on the calendar.
const hrTrainingSchema = new mongoose.Schema(
  {
    topic: { type: String, trim: true, required: true, maxlength: 150 },
    family: { type: String, trim: true, default: 'ALL' }, // 'ALL' or a role family key
    frequency: { type: String, enum: ['One time', 'Monthly', 'Quarterly', 'Yearly'], default: 'One time' },
    trainer: { type: String, trim: true, maxlength: 100, default: '' },
    date: { type: String, default: '' },
    status: { type: String, enum: ['Planned', 'Done', 'Cancelled'], default: 'Planned' },
    attendees: [{ type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee' }],
    attendedCount: { type: Number, min: 0, default: 0 },
    avgScore: { type: Number, min: 0, max: 100, default: null },
    // Planned from a skill gap: who and which skill.
    forEmployee: { type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee', default: null },
    forSkill: { type: String, trim: true, default: '' },
    notes: { type: String, trim: true, maxlength: 1000, default: '' },
    createdByName: { type: String, trim: true, default: '' },
    updatedByName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_training' }
);
hrTrainingSchema.index({ date: 1 });

module.exports = mongoose.models.HrTraining || mongoose.model('HrTraining', hrTrainingSchema);
