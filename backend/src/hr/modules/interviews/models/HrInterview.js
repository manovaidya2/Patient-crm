const mongoose = require('mongoose');
const { INTERVIEW_ROUNDS } = require('../../../constants');

const INTERVIEW_STATUSES = ['Scheduled', 'Done', 'No-show', 'Rescheduled', 'Cancelled'];
const INTERVIEW_MODES = ['In person', 'Phone', 'Video'];

// One interview of a candidate in one round. Done once its scorecard is saved.
const hrInterviewSchema = new mongoose.Schema(
  {
    candidate: { type: mongoose.Schema.Types.ObjectId, ref: 'HrCandidate', required: true },
    candidateName: { type: String, trim: true, default: '' },
    round: { type: String, enum: INTERVIEW_ROUNDS, required: true },
    // Who takes it: a person HR keeps (id as the Employees list gives it) and/or a typed name.
    interviewerId: { type: String, trim: true, default: '' },
    interviewerName: { type: String, trim: true, maxlength: 100, default: '' },
    date: { type: String, required: true },
    time: { type: String, default: '' },
    mode: { type: String, enum: INTERVIEW_MODES, default: 'In person' },
    status: { type: String, enum: INTERVIEW_STATUSES, default: 'Scheduled' },
    note: { type: String, trim: true, maxlength: 500, default: '' },
    scorecard: { type: mongoose.Schema.Types.ObjectId, ref: 'HrScorecard', default: null },
    createdByName: { type: String, trim: true, default: '' },
    updatedByName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_interviews' }
);
hrInterviewSchema.index({ candidate: 1, date: -1 });
hrInterviewSchema.index({ status: 1, date: 1 });

const HrInterview = mongoose.models.HrInterview || mongoose.model('HrInterview', hrInterviewSchema);
module.exports = HrInterview;
module.exports.INTERVIEW_STATUSES = INTERVIEW_STATUSES;
module.exports.INTERVIEW_MODES = INTERVIEW_MODES;
