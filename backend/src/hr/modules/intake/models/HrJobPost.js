const mongoose = require('mongoose');
const { CHANNELS } = require('../../../constants');

// A job posted on one channel. Candidates who came from it point back to it (HrCandidate.post).
const hrJobPostSchema = new mongoose.Schema(
  {
    request: { type: mongoose.Schema.Types.ObjectId, ref: 'HrRequest', default: null },
    role: { type: String, trim: true, required: true, maxlength: 80 },
    channel: { type: String, enum: CHANNELS, default: 'Naukri' },
    postedOn: { type: String, default: '' },
    cost: { type: Number, min: 0, default: 0 },
    // As reported by the channel (the candidates added in the CRM are counted separately).
    applicants: { type: Number, min: 0, default: 0 },
    shortlisted: { type: Number, min: 0, default: 0 },
    hired: { type: Number, min: 0, default: 0 },
    status: { type: String, enum: ['Draft', 'Live', 'Paused', 'Closed'], default: 'Live' },
    link: { type: String, trim: true, maxlength: 500, default: '' },
    createdByName: { type: String, trim: true, default: '' },
    updatedByName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_job_posts' }
);
hrJobPostSchema.index({ status: 1 });

module.exports = mongoose.models.HrJobPost || mongoose.model('HrJobPost', hrJobPostSchema);
