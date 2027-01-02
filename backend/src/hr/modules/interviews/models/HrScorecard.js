const mongoose = require('mongoose');

// The result of one interview: every rating, the scores, and the decision worked out by the server (scoring.js).
const hrScorecardSchema = new mongoose.Schema(
  {
    candidate: { type: mongoose.Schema.Types.ObjectId, ref: 'HrCandidate', required: true },
    candidateName: { type: String, trim: true, default: '' },
    interview: { type: mongoose.Schema.Types.ObjectId, ref: 'HrInterview', default: null },
    round: { type: String, required: true },
    roleFamily: { type: String, trim: true, default: '' },
    answers: [{ _id: false, qid: String, rating: { type: Number, min: 1, max: 5 }, note: { type: String, maxlength: 500, default: '' } }],
    pct: { type: Number, default: null },
    commonPct: { type: Number, default: null },
    rolePct: { type: Number, default: null },
    rated: { type: Number, default: 0 },
    decision: { key: String, label: String, tone: String, reason: String },
    // Must-ask questions rated 1-2 here, and must-ask questions not yet asked in any round.
    criticalLow: [{ type: String }],
    mustPending: [{ type: String }],
    notes: { type: String, trim: true, maxlength: 2000, default: '' },
    // Whether the decision was applied to the candidate (stage before -> after).
    applied: { type: Boolean, default: false },
    stageBefore: { type: String, default: '' },
    stageAfter: { type: String, default: '' },
    interviewerName: { type: String, trim: true, default: '' },
    date: { type: String, default: '' },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    byName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_scorecards' }
);
hrScorecardSchema.index({ candidate: 1, createdAt: 1 });

module.exports = mongoose.models.HrScorecard || mongoose.model('HrScorecard', hrScorecardSchema);
