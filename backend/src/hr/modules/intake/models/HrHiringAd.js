const mongoose = require('mongoose');

// A hiring campaign run on Meta (Facebook / Instagram), logged by hand.
const hrHiringAdSchema = new mongoose.Schema(
  {
    role: { type: String, trim: true, required: true, maxlength: 80 },
    location: { type: String, trim: true, maxlength: 120, default: '' },
    dailyBudget: { type: Number, min: 0, default: 0 },
    start: { type: String, default: '' },
    applicants: { type: Number, min: 0, default: 0 },
    spend: { type: Number, min: 0, default: 0 },
    status: { type: String, enum: ['Planned', 'Live', 'Paused', 'Done'], default: 'Planned' },
    notes: { type: String, trim: true, maxlength: 1000, default: '' },
    // What the HR Admin answered when it was not approved as it is: 'changes' = sent back to HR with a note (it waits
    // for HR, not for the HR Admin, until HR sends it again); 'rejected' = turned down, with the reason. seenAt: HR
    // has read a rejection (it then leaves their list).
    review: { state: { type: String, enum: ['', 'changes', 'rejected'], default: '' }, note: { type: String, trim: true, maxlength: 500, default: '' }, byName: { type: String, trim: true, default: '' }, at: { type: Date, default: null }, seenAt: { type: Date, default: null } },
    createdByName: { type: String, trim: true, default: '' },
    updatedByName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_hiring_ads' }
);

module.exports = mongoose.models.HrHiringAd || mongoose.model('HrHiringAd', hrHiringAdSchema);
