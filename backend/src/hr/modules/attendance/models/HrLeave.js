const mongoose = require('mongoose');

// A leave request. HR records it and decides it today; later a senior will (the decision is kept apart from who
// asked, in `approverRole`). Approving marks the days (V paid / U unpaid) and, for someone with a login, puts the
// leave on the Care Schedule (StaffLeave, kept in `staffLeave`).
const hrLeaveSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee', required: true },
    employeeName: { type: String, trim: true, default: '' },
    type: { type: String, trim: true, required: true },
    typeName: { type: String, trim: true, default: '' },
    paid: { type: Boolean, default: true },
    from: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    to: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    halfDay: { type: Boolean, default: false },
    days: { type: Number, min: 0, default: 0 },
    reason: { type: String, trim: true, maxlength: 500, default: '' },
    status: { type: String, enum: ['Pending', 'Approved', 'Rejected', 'Cancelled'], default: 'Pending' },
    requestedByName: { type: String, trim: true, default: '' },
    // Who decides: 'hr' today, 'senior' later.
    approverRole: { type: String, default: 'hr' },
    decidedByName: { type: String, trim: true, default: '' },
    decidedAt: { type: Date, default: null },
    decisionNote: { type: String, trim: true, maxlength: 300, default: '' },
    cancelledByName: { type: String, trim: true, default: '' },
    staffLeave: { type: mongoose.Schema.Types.ObjectId, ref: 'StaffLeave', default: null },
    // Asked by the person from their own panel (added 2026-12-17), with the photo / PDF of the filled leave form.
    selfApplied: { type: Boolean, default: false },
    // 'short' = a short leave asked for ahead (coming late / leaving early by shortTime). It marks nothing: the day
    // clock and the attendance rules still decide the day; the approval is the permission on record.
    kind: { type: String, enum: ['leave', 'short'], default: 'leave' },
    shortWhen: { type: String, enum: ['', 'late', 'early'], default: '' },
    shortTime: { type: String, default: '' },
    form: { type: String, default: '' },
    formName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_leaves' }
);
hrLeaveSchema.index({ status: 1 });
hrLeaveSchema.index({ employee: 1, from: 1 });

module.exports = mongoose.models.HrLeave || mongoose.model('HrLeave', hrLeaveSchema);
