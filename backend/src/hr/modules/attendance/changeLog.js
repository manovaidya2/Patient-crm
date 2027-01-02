// The Super Admin's record of attendance set or changed by hand (models/HrAttendanceChange.js): the register's save
// is wrapped so the day before and after is kept with who did it. Never stops the save it belongs to.
const HrAttendance = require('./models/HrAttendance');
const HrAttendanceChange = require('./models/HrAttendanceChange');
const HrLeave = require('./models/HrLeave');
const HrEmployee = require('../../models/HrEmployee');
const { findPerson } = require('../../services/people');
const { asyncHandler } = require('../../../middleware/errorHandler');
const { HR_LEVELS } = require('../../constants');
const input = require('../../utils/input');
const { today: todayOf, addDays } = require('../../utils/dates');

const TIME_KEYS = ['inTime', 'lunchOut', 'lunchIn', 'teaOut', 'teaIn', 'outTime'];
// A mark as kept in the record (or null for no mark).
const stateOf = (mark, leaveName = '') => (mark ? {
  code: mark.code || '', half: Boolean(mark.half), leaveName: leaveName || mark.leaveName || '',
  ...Object.fromEntries(TIME_KEYS.map((key) => [key, mark[key] || ''])),
} : null);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const actionOf = (before, after) => (!after ? 'cleared' : after.leaveName && after.leaveName !== before?.leaveName ? 'leave' : !before ? 'marked' : 'changed');

const leaveNameOf = async (mark) => {
  if (!mark?.leave) return '';
  const leave = await HrLeave.findById(mark.leave).select('typeName type').lean();
  return leave?.typeName || leave?.type || '';
};
const readMark = async (profileId, date) => {
  if (!profileId) return null;
  const mark = await HrAttendance.findOne({ employee: profileId, date }).select('-history').lean();
  return mark ? stateOf(mark, await leaveNameOf(mark)) : null;
};

// The Super Admin's own changes are not recorded (asked 2026-12-21: "super admin ki badlab list m nhi dikhe").
const write = (req, entry) => (req.hr?.level === HR_LEVELS.OWNER ? null : HrAttendanceChange.create({
  ...entry, by: req.user?._id || null, byName: req.user?.name || '', byLevel: req.hr?.level || '',
}).catch((error) => console.error('Attendance change could not be recorded:', error.message)));

// PUT /day/:personId: the day before the save, then the day after it (only when the save went through and something
// really changed).
const recordDaySave = (handler) => asyncHandler(async (req, res, next) => {
  const date = input.day(req.body?.date);
  let found = null;
  let before = null;
  try {
    found = date ? await findPerson(req.params.personId) : null;
    before = found?.profile ? await readMark(found.profile._id, date) : null;
  } catch { found = null; }
  const send = res.json.bind(res);
  res.json = (body) => {
    if (found && body?.success && (res.statusCode || 200) < 400) {
      const profileId = body.profileId || found.profile?._id;
      readMark(profileId, date).then(async (after) => {
        if (same(before, after)) return null;
        // A first mark makes the HR record in the same save: its name and code are read back.
        const profile = found.profile || (profileId ? await HrEmployee.findById(profileId).select('name code').lean() : null);
        return write(req, {
          employee: profileId || null, personName: found.user?.name || profile?.name || '', personCode: profile?.code || '', date,
          action: actionOf(before, after), before, after,
          reason: input.text(req.body?.regularise, 300) || '', note: input.text(req.body?.note, 300) || '',
        });
      }).catch((error) => console.error('Attendance change could not be recorded:', error.message));
    }
    return send(body);
  };
  return handler(req, res, next);
});

// "Mark unmarked as present": one line for each person it marked.
const recordAllPresent = (req, { profile, person, date }) => write(req, {
  employee: profile._id, personName: person?.name || profile.name || '', personCode: profile.code || '', date,
  action: 'all_present', before: null, after: stateOf({ code: 'P' }),
});

// @route GET /api/hr/attendance/changes?from=YYYY-MM-DD&to=YYYY-MM-DD&by=<user id>   Super Admin only.
// The changes made in the date range (when they were made), newest first, with who made them.
const listChanges = asyncHandler(async (req, res) => {
  if (req.hr?.level !== HR_LEVELS.OWNER) return res.status(403).json({ success: false, message: 'Only the Super Admin sees the attendance changes.' });
  const today = todayOf();
  const to = input.day(req.query.to) || today;
  const from = input.day(req.query.from) || addDays(to, -30);
  if (from > to) return res.status(400).json({ success: false, message: 'The start date is after the end date' });
  const filter = { byLevel: { $ne: HR_LEVELS.OWNER }, createdAt: { $gte: new Date(`${from}T00:00:00+05:30`), $lte: new Date(`${to}T23:59:59.999+05:30`) } };
  if (req.query.by && /^[a-f0-9]{24}$/i.test(String(req.query.by))) filter.by = req.query.by;
  const rows = await HrAttendanceChange.find(filter).sort({ createdAt: -1 }).limit(1000).lean();
  // Who made changes in the range (for the filter), counted.
  const people = await HrAttendanceChange.aggregate([
    { $match: { byLevel: filter.byLevel, createdAt: filter.createdAt } },
    { $group: { _id: '$by', name: { $last: '$byName' }, level: { $last: '$byLevel' }, count: { $sum: 1 } } },
    { $sort: { count: -1 } },
  ]);
  res.json({
    success: true, from, to,
    by: people.map((p) => ({ id: p._id ? String(p._id) : '', name: p.name || 'Unknown', level: p.level || '', count: p.count })),
    rows: rows.map((r) => ({ id: String(r._id), at: r.createdAt, date: r.date, personName: r.personName, personCode: r.personCode, action: r.action, before: r.before, after: r.after, reason: r.reason, note: r.note, byName: r.byName, byLevel: r.byLevel })),
  });
});

module.exports = { recordDaySave, recordAllPresent, listChanges, stateOf, actionOf };
