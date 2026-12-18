const mongoose = require('mongoose');
const { ROLE_FAMILY_KEYS, REQUEST_STATUSES } = require('../constants');

// A manpower request: a position the business needs to fill. Planned -> (owner approves) Approved -> Open (posted)
// -> Filled, or Cancelled. Shared by Manpower & JDs, Job Posts, Candidates and Offers.
const hrRequestSchema = new mongoose.Schema(
  {
    role: { type: String, trim: true, required: true, maxlength: 80 },
    roleFamily: { type: String, enum: ROLE_FAMILY_KEYS, default: 'other' },
    department: { type: String, trim: true, maxlength: 60, default: '' },
    // The business system the hire will work in ('operation' ...).
    system: { type: String, trim: true, default: 'operation' },
    positions: { type: Number, min: 1, max: 200, default: 1 },
    filled: { type: Number, min: 0, default: 0 },
    reason: { type: String, trim: true, maxlength: 500, default: '' },
    priority: { type: String, enum: ['High', 'Medium', 'Low'], default: 'Medium' },
    status: { type: String, enum: REQUEST_STATUSES, default: 'Planned' },
    jd: { type: mongoose.Schema.Types.ObjectId, ref: 'HrJd', default: null },
    salaryMin: { type: Number, min: 0, default: 0 },
    salaryMax: { type: Number, min: 0, default: 0 },
    raisedOn: { type: String, default: '' },
    neededBy: { type: String, default: '' },
    raisedByName: { type: String, trim: true, default: '' },
    approvedByName: { type: String, trim: true, default: '' },
    approvedAt: { type: Date, default: null },
    notes: { type: String, trim: true, maxlength: 1000, default: '' },
    // What the HR Admin answered when it was not approved as it is: 'changes' = sent back to HR with a note (it waits
    // for HR, not for the HR Admin, until HR sends it again); 'rejected' = turned down, with the reason. seenAt: HR
    // has read a rejection (it then leaves their list).
    review: { state: { type: String, enum: ['', 'changes', 'rejected'], default: '' }, note: { type: String, trim: true, maxlength: 500, default: '' }, byName: { type: String, trim: true, default: '' }, at: { type: Date, default: null }, seenAt: { type: Date, default: null } },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedByName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_requests' }
);
hrRequestSchema.index({ status: 1 });

module.exports = mongoose.models.HrRequest || mongoose.model('HrRequest', hrRequestSchema);
