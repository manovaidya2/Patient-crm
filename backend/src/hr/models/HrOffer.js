const mongoose = require('mongoose');
const { OFFER_STATUSES } = require('../constants');

// An offer to a candidate. Accepted -> "Create employee and start TRP" makes the HR record (and, if asked, the login
// in the business system the person will work in).
const hrOfferSchema = new mongoose.Schema(
  {
    candidate: { type: mongoose.Schema.Types.ObjectId, ref: 'HrCandidate', required: true },
    candidateName: { type: String, trim: true, default: '' },
    request: { type: mongoose.Schema.Types.ObjectId, ref: 'HrRequest', default: null },
    role: { type: String, trim: true, maxlength: 80, default: '' },
    department: { type: String, trim: true, maxlength: 60, default: '' },
    ctc: { type: Number, min: 0, default: 0 },
    joiningDate: { type: String, default: '' },
    offerDate: { type: String, default: '' },
    status: { type: String, enum: OFFER_STATUSES, default: 'Draft' },
    referencesChecked: { type: String, enum: ['No', 'Partial', 'Yes'], default: 'No' },
    notes: { type: String, trim: true, maxlength: 1000, default: '' },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee', default: null },
    createdByName: { type: String, trim: true, default: '' },
    updatedByName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_offers' }
);
hrOfferSchema.index({ status: 1 });

module.exports = mongoose.models.HrOffer || mongoose.model('HrOffer', hrOfferSchema);
