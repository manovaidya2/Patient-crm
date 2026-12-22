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
    // A working day with no attendance: paid, loss of pay, or (asked 2026-12-17) Absent once it is over.
    unmarkedDay: { type: String, enum: ['paid', 'unpaid', 'absent'], default: 'paid' },
    // With 'absent': the first day it applies (days before it count as 'paid', so months from before the day clock
    // are not turned into Absent).
    absentFrom: { type: String, default: '' },
    // Office networks (asked 2026-12-17): Start day and End day only from these, except on a work-from-home day.
    // key = the public IPv4 address, or 'v6:' + the IPv6 /64 network (attendance/network.js).
    officeNetworks: [{ _id: false, key: { type: String, trim: true }, ip: { type: String, trim: true }, name: { type: String, trim: true, maxlength: 60 }, addedByName: { type: String, trim: true, default: '' }, addedAt: { type: Date, default: Date.now } }],
    officeNetworkOnly: { type: Boolean, default: false },
    // Attendance rules (asked 2026-12-14): all in minutes from the person's shift, so they fit any shift.
    // Start after the grace minutes and BEFORE this many minutes after the shift start = Short leave (12:00 itself is
    // already a Half day, asked 2026-12-14); from then and before halfDayUntilMinutes = Half day; later = Absent.
    shortLeaveUntilMinutes: { type: Number, min: 0, max: 720, default: 120 },
    halfDayUntilMinutes: { type: Number, min: 0, max: 1440, default: 240 },
    // Leaving early as a half day is allowed from this many minutes after the shift start (1:30 pm); earlier = Absent.
    halfDayLeaveAfterMinutes: { type: Number, min: 0, max: 1440, default: 210 },
    // End up to this many minutes before the shift end = Short leave; earlier = Half day.
    earlyShortLeaveMinutes: { type: Number, min: 0, max: 720, default: 120 },
    // Every month one short leave and one half day cost nothing (asked 2026-12-14). After that a short leave cuts
    // shortLeaveCutDays of a day's pay (a quarter: half of a half day) and a half day cuts half a day.
    shortLeavesFree: { type: Number, min: 0, max: 31, default: 1 },
    halfDaysFree: { type: Number, min: 0, max: 31, default: 1 },
    shortLeaveCutDays: { type: Number, min: 0, max: 1, default: 0.25 },
    lunchMinutes: { type: Number, min: 0, max: 240, default: 45 },
    teaMinutes: { type: Number, min: 0, max: 120, default: 15 },
    fullDayHours: { type: Number, min: 1, max: 24, default: 8 },
    absentBelowHours: { type: Number, min: 0, max: 24, default: 3 },
    // A half day beyond the free ones: cut from the salary, or taken from the paid leave balance first.
    halfDayFrom: { type: String, enum: ['leave', 'salary'], default: 'salary' },
    // Applying for leave closes for the month once this many days of this leave type (asked or approved) fall in it;
    // HR can open it again for the person (asked 2026-12-17: "2 casual leave ... block ... hr unblock kare"). 0 = never.
    leaveBlockAfter: { type: Number, min: 0, max: 31, default: 2 },
    leaveBlockType: { type: String, trim: true, default: 'CL' },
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
