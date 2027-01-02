const mongoose = require('mongoose');

// One interview question in a kit. bank: 'r1' / 'fin' (common, asked to everyone) or a role family key (position
// questions). `qid` is the question's lasting id: scorecards keep their ratings against it. A removed question is
// switched off (active false), never deleted, so old scorecards still read.
const hrQuestionSchema = new mongoose.Schema(
  {
    qid: { type: String, required: true, trim: true },
    bank: { type: String, required: true, trim: true },
    order: { type: Number, default: 0 },
    competency: { type: String, trim: true, maxlength: 60, default: 'Role fit' },
    text: { type: String, trim: true, required: true, maxlength: 600 },
    good: { type: String, trim: true, maxlength: 400, default: '' },
    flag: { type: String, trim: true, maxlength: 400, default: '' },
    probeLow: { type: String, trim: true, maxlength: 400, default: '' },
    probeHigh: { type: String, trim: true, maxlength: 400, default: '' },
    mustAsk: { type: Boolean, default: false },
    weight: { type: Number, min: 0.5, max: 5, default: 1 },
    active: { type: Boolean, default: true },
    updatedByName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_questions' }
);
hrQuestionSchema.index({ qid: 1 }, { unique: true });
hrQuestionSchema.index({ bank: 1, order: 1 });

module.exports = mongoose.models.HrQuestion || mongoose.model('HrQuestion', hrQuestionSchema);
