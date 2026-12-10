const mongoose = require('mongoose');

// The office rules HR works with: one record (key 'main'). Until it is saved the first time, the defaults in
// utils/settings.js apply.
const hrSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: 'main' },
    shiftStart: { type: String, default: '10:00' },
    shiftEnd: { type: String, default: '19:00' },
    // Minutes after the start time that still count as on time.
    graceMinutes: { type: Number, min: 0, max: 120, default: 10 },
    // The office's weekly off (0 = Sunday ... 6 = Saturday). The clinic is closed on Wednesday.
    weeklyOff: { type: Number, min: 0, max: 6, default: 3 },
    probationDays: { type: Number, min: 0, max: 365, default: 90 },
    departments: [{ type: String, trim: true }],
    holidays: [{ _id: false, date: { type: String, required: true }, name: { type: String, trim: true, required: true } }],
    // Attendance and leave.
    lateToHalfDay: { type: Number, min: 0, max: 31, default: 3 },
    leaveTypes: [{ _id: false, code: { type: String, trim: true }, name: { type: String, trim: true }, daysPerYear: { type: Number, min: 0, max: 365 }, paid: { type: Boolean, default: true } }],
    unmarkedDay: { type: String, enum: ['paid', 'unpaid'], default: 'paid' },
    // Joining, notice, growth.
    trpDays: { type: Number, min: 0, max: 30, default: 2 },
    trpSelect: { type: Number, min: 0, max: 100, default: 70 },
    trpExtend: { type: Number, min: 0, max: 100, default: 55 },
    noticeProbationDays: { type: Number, min: 0, max: 180, default: 15 },
    noticeConfirmedDays: { type: Number, min: 0, max: 180, default: 30 },
    incrementMonths: { type: Number, min: 0, max: 60, default: 12 },
    minTenureMonths: { type: Number, min: 0, max: 60, default: 6 },
    pipDays: { type: Number, min: 0, max: 180, default: 30 },
    // Interviews.
    ivAdvance: { type: Number, min: 0, max: 100, default: 75 },
    ivHold: { type: Number, min: 0, max: 100, default: 60 },
    ivMinRated: { type: Number, min: 1, max: 100, default: 6 },
    ivCommonWeight: { type: Number, min: 0, max: 100, default: 40 },
    ivRoleWeight: { type: Number, min: 0, max: 100, default: 60 },
    // Performance score = KPI + attendance + feedback (weights in %).
    wKpi: { type: Number, min: 0, max: 100, default: 60 },
    wAttendance: { type: Number, min: 0, max: 100, default: 20 },
    wFeedback: { type: Number, min: 0, max: 100, default: 20 },
    // Payroll.
    pfOn: { type: Boolean, default: false },
    pfRate: { type: Number, min: 0, max: 100, default: 12 },
    esiOn: { type: Boolean, default: false },
    esiRate: { type: Number, min: 0, max: 100, default: 0.75 },
    esiCeiling: { type: Number, min: 0, default: 21000 },
    updatedByName: { type: String, trim: true, default: '' },
  },
  { timestamps: true, collection: 'hr_settings' }
);

module.exports = mongoose.model('HrSettings', hrSettingsSchema);
