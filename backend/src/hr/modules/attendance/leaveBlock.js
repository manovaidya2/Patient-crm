const HrLeave = require('./models/HrLeave');
const R = require('./rules');
const S = require('./service');

// Leave applying closes for a month (asked 2026-12-17: "2 casual leave le li hain to wo aage leave apply nhi kar paaye,
// block rhe unke side se, wo hr jab unblock kare to wo fir apply kar paaye"). Once `leaveBlockAfter` days of the
// `leaveBlockType` leave (casual leave by default), asked or approved, fall in a month, the person cannot ask for any
// more leave touching that month from their own panel. HR can open it again for that person and month; the next month
// starts fresh. HR itself can always record leave for anyone.

const LIVE = ['Pending', 'Approved'];

// The days of a leave that fall in `month` (weekly offs and holidays left out).
const daysInMonth = (leave, month, isOff) => {
  const from = leave.from > R.monthStart(month) ? leave.from : R.monthStart(month);
  const to = leave.to < R.monthEnd(month) ? leave.to : R.monthEnd(month);
  if (to < from) return 0;
  return R.leaveDays({ from, to, halfDay: leave.halfDay, isOff }).count;
};

// Is a day off for this person (their weekly off or a holiday)?
const offTest = (person, settings) => {
  const holidays = S.holidaySet(settings);
  const weeklyOff = S.weeklyOffOf(person, settings);
  return (day) => Boolean(R.autoCode(day, { holidays, weeklyOff }));
};

// The months a span of days touches, in order.
const monthsOf = (from, to) => {
  const out = [];
  for (let month = R.monthOf(from); month <= R.monthOf(to); month = nextMonth(month)) out.push(month);
  return out;
};
const nextMonth = (month) => {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};

// What a month looks like for one person: how many days of the counted type, the limit, and whether it is closed.
// `profile`: the person's HR record (or null), `exceptId`: a leave left out of the count.
const monthState = async ({ profile, person, settings, month, exceptId = null }) => {
  const limit = Number(settings.leaveBlockAfter) || 0;
  const type = settings.leaveBlockType || 'CL';
  const typeName = settings.leaveTypes.find((t) => t.code === type)?.name || type;
  const unblock = (profile?.leaveUnblocks || []).find((u) => u.month === month) || null;
  let used = 0;
  if (profile && limit) {
    const leaves = await HrLeave.find({ employee: profile._id, type, status: { $in: LIVE }, from: { $lte: R.monthEnd(month) }, to: { $gte: R.monthStart(month) }, ...(exceptId ? { _id: { $ne: exceptId } } : {}) }).select('from to halfDay').lean();
    const isOff = offTest(person, settings);
    used = leaves.reduce((sum, leave) => sum + daysInMonth(leave, month, isOff), 0);
  }
  return {
    month, label: R.monthLabel(month), limit, type, typeName, used,
    blocked: Boolean(limit) && used >= limit && !unblock,
    unblocked: unblock ? { byName: unblock.byName, at: unblock.at, note: unblock.note } : null,
  };
};

// Can this person ask for this leave from their own panel? Returns '' or the reason it is refused.
// `states`: monthState of every month the leave touches (and of this month).
const refusal = ({ states, leave, person, settings }) => {
  const closed = states.find((s) => s.blocked);
  if (closed) return `Asking for leave is closed for ${closed.label}: you have ${closed.used} day${closed.used === 1 ? '' : 's'} of ${closed.typeName} that month (${closed.limit} allowed). Ask HR to open it for you.`;
  if (leave.type !== (settings.leaveBlockType || 'CL')) return '';
  const isOff = offTest(person, settings);
  for (const s of states) {
    if (!s.limit || s.unblocked) continue;
    const adding = daysInMonth(leave, s.month, isOff);
    if (adding && s.used + adding > s.limit) {
      const left = Math.max(s.limit - s.used, 0);
      return `Only ${left} more day${left === 1 ? '' : 's'} of ${s.typeName} can be asked for in ${s.label} (${s.limit} a month). Ask for fewer days, another leave type, or ask HR to open it for you.`;
    }
  }
  return '';
};

// Everyone whose leave applying is closed (or was opened by HR) in a month: for HR's Leave requests page.
// `people`: loadPeople(); returns [{ personId, profileId, name, used, limit, blocked, unblocked }].
const monthList = async ({ people, settings, month }) => {
  const limit = Number(settings.leaveBlockAfter) || 0;
  if (!limit) return [];
  const type = settings.leaveBlockType || 'CL';
  const leaves = await HrLeave.find({ type, status: { $in: LIVE }, from: { $lte: R.monthEnd(month) }, to: { $gte: R.monthStart(month) } }).select('employee from to halfDay').lean();
  const byProfile = new Map(people.filter((p) => p.profileId).map((p) => [p.profileId, p]));
  const used = new Map();
  for (const leave of leaves) {
    const person = byProfile.get(String(leave.employee));
    if (!person) continue;
    used.set(person.profileId, (used.get(person.profileId) || 0) + daysInMonth(leave, month, offTest(person, settings)));
  }
  const HrEmployee = require('../../models/HrEmployee');
  const opened = await HrEmployee.find({ 'leaveUnblocks.month': month }).select('leaveUnblocks').lean();
  const openedBy = new Map(opened.map((p) => [String(p._id), p.leaveUnblocks.find((u) => u.month === month)]));
  const ids = new Set([...used.entries()].filter(([, n]) => n >= limit).map(([id]) => id).concat([...openedBy.keys()]));
  return [...ids].map((profileId) => {
    const person = byProfile.get(profileId);
    if (!person) return null;
    const unblock = openedBy.get(profileId) || null;
    const n = used.get(profileId) || 0;
    return { personId: person.id, profileId, name: person.name, used: n, limit, blocked: n >= limit && !unblock, unblocked: unblock ? { byName: unblock.byName, at: unblock.at, note: unblock.note } : null };
  }).filter(Boolean).sort((a, b) => Number(b.blocked) - Number(a.blocked) || a.name.localeCompare(b.name));
};

module.exports = { daysInMonth, monthsOf, nextMonth, monthState, refusal, monthList };
