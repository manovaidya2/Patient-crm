const mongoose = require('mongoose');

// One person's attendance on one day. Today HR marks it; later staff will mark their own Start / End time from
// their panel (source 'self') and HR checks and corrects it. Every change is kept in `history`.
const hrAttendanceSchema = new mongoose.Schema(
  {
    employee: { type: mongoose.Schema.Types.ObjectId, ref: 'HrEmployee', required: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    code: { type: String, enum: ['P', 'L', 'H', 'A', 'V', 'U', 'W', 'O'], required: true },
    // A half-day leave (V or U): the other half was worked.
    half: { type: Boolean, default: false },
    inTime: { type: String, default: '' },
    outTime: { type: String, default: '' },
    // Lunch: the working clock stops between these two.
    lunchOut: { type: String, default: '' },
    lunchIn: { type: String, default: '' },
    // Tea break (added 2026-12-19): one a day, after the lunch. The working clock stops between these two as well.
    teaOut: { type: String, default: '' },
    teaIn: { type: String, default: '' },
    // Worked out by the attendance rules (dayRules.js) with the settings of that day, and kept: a later change of the
    // rules never changes a past day.
    workMinutes: { type: Number, default: null },
    lunchMinutes: { type: Number, default: null },
    teaMinutes: { type: Number, default: null },
    arrival: { type: String, enum: ['', 'on_time', 'late', 'short_leave', 'half_day', 'absent'], default: '' },
    departure: { type: String, enum: ['', 'on_time', 'short_leave', 'half_day', 'absent'], default: '' },
    shortLeave: { type: Number, default: 0 },
    flags: [{ type: String }],
    ruleNote: { type: String, trim: true, maxlength: 300, default: '' },
    // A half day taken from the leave balance (the leave type's code) instead of the salary.
    chargedTo: { type: String, trim: true, default: '' },
    // HR set the day by hand, against the rules, with a reason.
    regularised: { byName: { type: String, default: '' }, at: { type: Date, default: null }, reason: { type: String, trim: true, maxlength: 300, default: '' }, from: { type: String, default: '' } },
    source: { type: String, enum: ['hr', 'self', 'leave'], default: 'hr' },
    leave: { type: mongoose.Schema.Types.ObjectId, ref: 'HrLeave', default: null },
    note: { type: String, trim: true, maxlength: 300, default: '' },
    // Where Start day / End day were pressed (added 2026-12-17): the address, the office network it matched, and
    // whether the day was a work-from-home day.
    wfh: { type: Boolean, default: false },
    inIp: { type: String, default: '' },
    inNetwork: { type: String, default: '' },
    outIp: { type: String, default: '' },
    outNetwork: { type: String, default: '' },
    byName: { type: String, trim: true, default: '' },
    history: [{ _id: false, at: { type: Date, default: Date.now }, byName: String, code: String, inTime: String, outTime: String, note: String }],
  },
  { timestamps: true, collection: 'hr_attendance' }
);
hrAttendanceSchema.index({ employee: 1, date: 1 }, { unique: true });
hrAttendanceSchema.index({ date: 1 });

module.exports = mongoose.models.HrAttendance || mongoose.model('HrAttendance', hrAttendanceSchema);
