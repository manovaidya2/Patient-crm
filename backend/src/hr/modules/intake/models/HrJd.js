const mongoose = require('mongoose');
const { ROLE_FAMILY_KEYS } = require('../../../constants');

// A job description. The sample's eight JDs are copied in the first time the list is opened (rules.DEFAULT_JDS).
const hrJdSchema = new mongoose.Schema(
  {
    title: { type: String, trim: true, required: true, maxlength: 80 },
    roleFamily: { type: String, enum: ROLE_FAMILY_KEYS, default: 'other' },
    purpose: { type: String, trim: true, maxlength: 500, default: '' },
    // One responsibility per line.
    responsibilities: { type: String, trim: true, maxlength: 3000, default: '' },
    skills: { type: String, trim: true, maxlength: 1000, default: '' },
    kras: { type: String, trim: true, maxlength: 1000, default: '' },
    notes: { type: String, trim: true, maxlength: 1000, default: '' }, // salary range and notes
    // The JD as a PDF (optional): uploaded with the JD, stored compressed in uploads/hr/jds, and downloaded wherever
    // the JD is used (the JD list, its job posts). `pdf` is the stored path; it is never sent to the page.
    pdf: { type: String, trim: true, default: '' },
    pdfName: { type: String, trim: true, maxlength: 140, default: '' },
    pdfSize: { type: Number, default: 0 },
    pdfUploadedByName: { type: String, trim: true, default: '' },
    pdfUploadedAt: { type: Date, default: null },
    archived: { type: Boolean, default: false },
    seeded: { type: Boolean, default: false },
    createdByName: { type: String, trim: true, default: '' },
    updatedByName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_jds' }
);

module.exports = mongoose.models.HrJd || mongoose.model('HrJd', hrJdSchema);
