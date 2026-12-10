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
    source: { type: String, enum: ['hr', 'self', 'leave'], default: 'hr' },
    leave: { type: mongoose.Schema.Types.ObjectId, ref: 'HrLeave', default: null },
    note: { type: String, trim: true, maxlength: 300, default: '' },
    byName: { type: String, trim: true, default: '' },
    history: [{ _id: false, at: { type: Date, default: Date.now }, byName: String, code: String, inTime: String, outTime: String, note: String }],
  },
  { timestamps: true, collection: 'hr_attendance' }
);
hrAttendanceSchema.index({ employee: 1, date: 1 }, { unique: true });
hrAttendanceSchema.index({ date: 1 });

module.exports = mongoose.models.HrAttendance || mongoose.model('HrAttendance', hrAttendanceSchema);
