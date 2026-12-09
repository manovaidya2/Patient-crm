const mongoose = require('mongoose');
const { EMPLOYMENT_TYPES, EMPLOYEE_STATUSES } = require('../constants');

// HR's record of one person. The person's login (name, login email, role, on / off) stays with the business system
// they work in; this holds only what HR adds. It is made the first time HR saves something for the person.
// `user` is empty for staff who work without a login (housekeeping, security ...), whom HR adds by hand.
// Its own collection name, so it never meets the collections of the HR pages removed on 2026-12-08 ("hremployees").
const hrEmployeeSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    // The business system the person works in ('operation', 'hr' ...). For a login it follows the login's role.
    system: { type: String, trim: true, lowercase: true, default: 'operation' },
    // Employee code (MV-0001 ...), given when the record is made.
    code: { type: String, trim: true, uppercase: true, default: '' },

    // Only for people without a login (a login's name and email come from the login).
    name: { type: String, trim: true, maxlength: 100, default: '' },
    email: { type: String, trim: true, lowercase: true, maxlength: 120, default: '' },
    // Contact number. For a login it is used when HR has typed one here; else the login's number shows.
    phone: { type: String, trim: true, maxlength: 20, default: '' },

    // Empty = what the person's role gives (see connectors).
    department: { type: String, trim: true, maxlength: 60, default: '' },
    designation: { type: String, trim: true, maxlength: 80, default: '' },
    employmentType: { type: String, enum: EMPLOYMENT_TYPES, default: 'full_time' },
    status: { type: String, enum: EMPLOYEE_STATUSES, default: 'active' },
    // Dates are calendar days, YYYY-MM-DD ('' = not filled).
    joiningDate: { type: String, default: '' },
    confirmationDate: { type: String, default: '' },
    exitDate: { type: String, default: '' },

    // Own weekly off (0 = Sunday ... 6 = Saturday) and timing; empty = the office's (HR Settings).
    weeklyOff: { type: Number, min: 0, max: 6, default: null },
    shiftStart: { type: String, default: '' },
    shiftEnd: { type: String, default: '' },

    dob: { type: String, default: '' },
    gender: { type: String, default: '' },
    bloodGroup: { type: String, default: '' },
    address: { type: String, trim: true, maxlength: 400, default: '' },
    emergency: {
      name: { type: String, trim: true, maxlength: 100, default: '' },
      relation: { type: String, trim: true, maxlength: 40, default: '' },
      phone: { type: String, trim: true, maxlength: 20, default: '' },
    },
    notes: { type: String, trim: true, maxlength: 1000, default: '' },

    // Someone who has a login but is not staff (the owner, a test login): hidden from the lists and the counts.
    excluded: { type: Boolean, default: false },
    excludedReason: { type: String, trim: true, maxlength: 200, default: '' },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    createdByName: { type: String, trim: true, default: '' },
    updatedByName: { type: String, trim: true, default: '' },
    // Every save: who, when and which details changed.
    history: [{
      _id: false,
      at: { type: Date, default: Date.now },
      by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      byName: { type: String, trim: true, default: '' },
      changes: [{ type: String, trim: true }],
    }],
  },
  { timestamps: true, collection: 'hr_employees' }
);

// One HR record per login; one person per employee code.
hrEmployeeSchema.index({ user: 1 }, { unique: true, partialFilterExpression: { user: { $type: 'objectId' } } });
hrEmployeeSchema.index({ code: 1 }, { unique: true, partialFilterExpression: { code: { $gt: '' } } });

module.exports = mongoose.model('HrEmployee', hrEmployeeSchema);
