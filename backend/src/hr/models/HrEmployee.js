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
    // Months HR opened leave applying again after it closed (HR Settings: leaveBlockAfter), added 2026-12-17.
    leaveUnblocks: [{ _id: false, month: { type: String, match: /^\d{4}-\d{2}$/ }, byName: { type: String, trim: true, default: '' }, at: { type: Date, default: Date.now }, note: { type: String, trim: true, maxlength: 300, default: '' } }],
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
    // The kind of job (constants ROLE_FAMILIES); empty = from the login's role.
    roleFamily: { type: String, trim: true, default: '' },
    // The senior this person reports to (another HR record). Leave approval moves to the senior later.
    reportsTo: { type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee', default: null },
    // Monthly pay in rupees. Confidential: shown only to the HR team and the Super Admin.
    pay: {
      ctc: { type: Number, min: 0, default: 0 },
      basic: { type: Number, min: 0, default: 0 },
      hra: { type: Number, min: 0, default: 0 },
      allowance: { type: Number, min: 0, default: 0 },
      // The days the monthly salary is counted on, for a day's pay (30, 31, 26 ...). 0 = the calendar days of the month.
      monthDays: { type: Number, min: 0, max: 31, default: 0 },
    },
    bank: {
      accountName: { type: String, trim: true, maxlength: 100, default: '' },
      accountNumber: { type: String, trim: true, maxlength: 30, default: '' },
      ifsc: { type: String, trim: true, uppercase: true, maxlength: 15, default: '' },
      bankName: { type: String, trim: true, maxlength: 80, default: '' },
      pan: { type: String, trim: true, uppercase: true, maxlength: 12, default: '' },
    },
    // Joining documents (constants DOCUMENTS): received or not, and the uploaded copy.
    documents: [{
      _id: false,
      name: { type: String, trim: true, required: true },
      status: { type: String, enum: ['pending', 'received', 'not_needed'], default: 'pending' },
      file: { type: String, default: '' },
      fileName: { type: String, default: '' },
      at: { type: Date, default: null },
      byName: { type: String, trim: true, default: '' },
    }],
    // The hiring records this person came from.
    candidate: { type: mongoose.Schema.Types.ObjectId, ref: 'HrCandidate', default: null },
    offer: { type: mongoose.Schema.Types.ObjectId, ref: 'HrOffer', default: null },

    // Leaving: why, and whether the person may be hired again (the HR Admin / Super Admin decide).
    exitReason: { type: String, trim: true, maxlength: 200, default: '' },
    doNotRehire: { type: Boolean, default: false },
    doNotRehireReason: { type: String, trim: true, maxlength: 300, default: '' },
    // Earlier spells of work (a rehire keeps the old joining and exit dates here).
    pastSpells: [{ _id: false, joiningDate: String, exitDate: String, exitReason: String, code: String }],

    // A login asked for this person from the system they work in (Operation > Team Members, HR > Roles & Access).
    // '' = never asked by hand (a hire from a candidate with no login still counts as waiting); 'done' = the login was
    // made there; 'dismissed' = they work without a login.
    loginRequest: {
      state: { type: String, enum: ['', 'pending', 'done', 'dismissed'], default: '' },
      at: { type: Date, default: null }, byName: { type: String, trim: true, default: '' }, note: { type: String, trim: true, maxlength: 200, default: '' },
      doneAt: { type: Date, default: null }, doneByName: { type: String, trim: true, default: '' },
    },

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
