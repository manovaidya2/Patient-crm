const mongoose = require('mongoose');

// Every attendance mark set or changed by hand in the register (asked 2026-12-21: "super admin k pass ek tab ho jisme
// wo saare note hota rhe and admin ko pata ho kis kis pe hr ne ya kisi ne change kiya hain"): whose day, which day,
// what it was before and after, who did it and when. Written by the HR register only (not by staff pressing their
// own Start day / End day, not by the system's own day close, and not the Super Admin's own changes). Read by
// the Super Admin.
const stateSchema = new mongoose.Schema(
  {
    code: { type: String, default: '' },
    half: { type: Boolean, default: false },
    leaveName: { type: String, default: '' },
    inTime: { type: String, default: '' },
    lunchOut: { type: String, default: '' },
    lunchIn: { type: String, default: '' },
    teaOut: { type: String, default: '' },
    teaIn: { type: String, default: '' },
    outTime: { type: String, default: '' },
  },
  { _id: false }
);

const hrAttendanceChangeSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee', default: null, index: true },
    personName: { type: String, trim: true, default: '' },
    personCode: { type: String, trim: true, default: '' },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    // 'marked' (nothing before), 'changed', 'cleared' (nothing after), 'leave' (a leave chosen in the register),
    // 'all_present' (the "Mark unmarked as present" button).
    action: { type: String, enum: ['marked', 'changed', 'cleared', 'leave', 'all_present'], required: true },
    before: { type: stateSchema, default: null },
    after: { type: stateSchema, default: null },
    // The reason given when HR set a status against the rules, and the note typed with it.
    reason: { type: String, trim: true, maxlength: 300, default: '' },
    note: { type: String, trim: true, maxlength: 300, default: '' },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    byName: { type: String, trim: true, default: '' },
    // 'staff' (HR) or 'admin' (HR Admin).
    byLevel: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_attendance_changes' }
);
hrAttendanceChangeSchema.index({ createdAt: -1 });
hrAttendanceChangeSchema.index({ date: 1 });

module.exports = mongoose.models.HrAttendanceChange || mongoose.model('HrAttendanceChange', hrAttendanceChangeSchema);
