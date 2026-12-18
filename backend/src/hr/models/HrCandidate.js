const mongoose = require('mongoose');
const { ROLE_FAMILY_KEYS, CANDIDATE_STAGES } = require('../constants');

// One candidate, from the first call to joining. Shared by Candidates, Interviews and Offers.
const answerSchema = new mongoose.Schema({ _id: false, key: String, label: String, value: String });
const callSchema = new mongoose.Schema({
  at: { type: Date, default: Date.now },
  date: { type: String, default: '' },
  outcome: { type: String, trim: true, default: '' },
  note: { type: String, trim: true, maxlength: 1000, default: '' },
  nextFollowUp: { type: String, default: '' },
  byName: { type: String, trim: true, default: '' },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
});

const hrCandidateSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, required: true, maxlength: 100 },
    phone: { type: String, trim: true, maxlength: 20, default: '' },
    email: { type: String, trim: true, lowercase: true, maxlength: 120, default: '' },
    request: { type: mongoose.Schema.Types.ObjectId, ref: 'HrRequest', default: null },
    role: { type: String, trim: true, maxlength: 80, default: '' },
    roleFamily: { type: String, enum: ROLE_FAMILY_KEYS, default: 'other' },
    source: { type: String, trim: true, default: 'Naukri' },
    post: { type: mongoose.Schema.Types.ObjectId, ref: 'HrJobPost', default: null },
    experienceYears: { type: Number, min: 0, max: 60, default: 0 },
    currentSalary: { type: Number, min: 0, default: 0 },
    expectedSalary: { type: Number, min: 0, default: 0 },
    noticeDays: { type: Number, min: 0, max: 365, default: 0 },
    location: { type: String, trim: true, maxlength: 120, default: '' },
    stage: { type: String, enum: CANDIDATE_STAGES, default: 'New' },
    stageAt: { type: Date, default: Date.now },
    recruiterName: { type: String, trim: true, default: '' },
    nextFollowUp: { type: String, default: '' },
    notes: { type: String, trim: true, maxlength: 2000, default: '' },
    // The 15-question pre-interview form.
    preForm: [answerSchema],
    preFormAt: { type: Date, default: null },
    calls: [callSchema],
    resume: { type: String, default: '' },
    resumeName: { type: String, default: '' },
    // Every stage change: from, to, why, in which round, who and when (asked 2026-12-11: rejections at any round and
    // every exception are recorded, never lost).
    stageHistory: [{
      _id: false,
      at: { type: Date, default: Date.now },
      from: { type: String, default: '' },
      to: { type: String, default: '' },
      reason: { type: String, trim: true, maxlength: 120, default: '' },
      round: { type: String, trim: true, default: '' },
      note: { type: String, trim: true, maxlength: 500, default: '' },
      byName: { type: String, trim: true, default: '' },
    }],
    // Why the candidate is Rejected / Dropped / on Hold now, and the round it happened in.
    closedReason: { type: String, trim: true, maxlength: 120, default: '' },
    closedRound: { type: String, trim: true, default: '' },
    closedNote: { type: String, trim: true, maxlength: 500, default: '' },
    // The stage before Hold (Resume goes back to it).
    holdFrom: { type: String, default: '' },
    // Never hire again (integrity, fake documents ...): the HR Admin / Super Admin sets it; a new application with the
    // same phone warns.
    doNotHire: { type: Boolean, default: false },
    doNotHireReason: { type: String, trim: true, maxlength: 300, default: '' },
    noShows: { type: Number, default: 0 },
    // Set when the candidate joins.
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee', default: null },
    addedByName: { type: String, trim: true, default: '' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedByName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_candidates' }
);
hrCandidateSchema.index({ stage: 1 });
hrCandidateSchema.index({ nextFollowUp: 1 });

module.exports = mongoose.models.HrCandidate || mongoose.model('HrCandidate', hrCandidateSchema);
