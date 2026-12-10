// The ops module's rules as pure functions (tested in ops.test.js): periods, working days, proof checks, spot checks,
// floor-round slots, surprise-check times and the scorecard maths. Times are minutes after midnight, clinic time.
const crypto = require('crypto');
const { today, addDays, daysBetween, weekdayOf } = require('../../utils/dates');

// ---- clock (India time, from the server's clock, never the browser's) ----
const minutesNow = (now = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (type) => Number(parts.find((p) => p.type === type)?.value || 0);
  return get('hour') * 60 + get('minute');
};
const clockText = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const minutesOf = (clock) => { const [h, m] = String(clock || '').split(':').map(Number); return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null; };

// ---- days and periods ----
const mondayOf = (day) => addDays(day, -((weekdayOf(day) + 6) % 7));
const periodKey = (freq, day) => (freq === 'w' ? `W${mondayOf(day)}` : freq === 'm' ? day.slice(0, 7) : day);
const monthStart = (day) => `${day.slice(0, 7)}-01`;
const monthEnd = (day) => addDays(`${addDays(monthStart(day), 32).slice(0, 7)}-01`, -1);
// The office is closed on its weekly off and on holidays.
const isWorkingDay = (day, settings) => weekdayOf(day) !== settings.weeklyOff && !(settings.holidays || []).some((h) => h.date === day);
const daysIn = (from, to) => { const list = []; for (let d = from; d <= to; d = addDays(d, 1)) list.push(d); return list; };

// The scorecard periods. Ranges stop at today. `days`: days elapsed (at least 1).
const PERIODS = { this_week: 'This week', last_week: 'Last week', this_month: 'This month', last_month: 'Last month', last_90: 'Last 90 days' };
const periodRange = (key, now = today()) => {
  let from; let to;
  if (key === 'this_week') { from = mondayOf(now); to = now; }
  else if (key === 'last_week') { from = addDays(mondayOf(now), -7); to = addDays(from, 6); }
  else if (key === 'last_month') { from = monthStart(addDays(monthStart(now), -1)); to = monthEnd(from); }
  else if (key === 'last_90') { from = addDays(now, -89); to = now; }
  else { key = 'this_month'; from = monthStart(now); to = now; }
  return { key, label: PERIODS[key], from, to, days: Math.max(1, daysBetween(from, to) + 1) };
};
// The period just before, to compare with.
const previousRange = (range, now = today()) => {
  if (range.key === 'this_week') return periodRange('last_week', now);
  if (range.key === 'this_month') return periodRange('last_month', now);
  if (range.key === 'last_month') { const from = monthStart(addDays(range.from, -1)); return { key: 'prev', label: 'Month before', from, to: monthEnd(from), days: daysBetween(from, monthEnd(from)) + 1 }; }
  const to = addDays(range.from, -1);
  const from = addDays(to, -(range.days - 1));
  return { key: 'prev', label: 'Period before', from, to, days: range.days };
};

// ---- proof of work ----
const checkProof = (type, value, hasFile = false) => {
  const text = String(value ?? '').trim();
  if (type === 'number') return Number(text) > 0 ? { value: String(Number(text)) } : { error: 'Enter a number above zero' };
  if (type === 'link') return /^https?:\/\/\S+\.\S+/i.test(text) ? { value: text.slice(0, 500) } : { error: 'Paste a full link starting with http' };
  if (type === 'note') return text.length >= 20 ? { value: text.slice(0, 1000) } : { error: 'Write at least 20 characters' };
  if (type === 'keywords') return text.split(',').map((s) => s.trim()).filter(Boolean).length >= 3 ? { value: text.slice(0, 1000) } : { error: 'List at least 3 items separated by commas' };
  if (type === 'file') return hasFile ? { value: text.slice(0, 300) } : { error: 'Upload a photo or file that shows the work' };
  return { value: text.slice(0, 300) };
};

// A tick goes to a manager's spot check when it is part of a burst (5 or more ticks by the same person within 3
// minutes, this one included) or is picked at random (verifyPct %). Returns the reason, or ''.
const BURST_COUNT = 5;
const BURST_SECONDS = 180;
const spotCheckReason = ({ recentTicks = 0, random = Math.random(), verifyPct = 20 }) => {
  if (recentTicks + 1 >= BURST_COUNT) return 'Several tasks ticked within 3 minutes';
  if (random < verifyPct / 100) return 'Random spot check';
  return '';
};

// ---- floor rounds ----
// A round every 30 minutes from the office start to half an hour before it closes (10:00 to 18:30 = 18 slots).
const roundSlots = (settings) => {
  const start = minutesOf(settings.shiftStart) ?? 600;
  const last = Math.max(start, (minutesOf(settings.shiftEnd) ?? 1140) - 30);
  const slots = [];
  for (let m = start; m <= last; m += 30) slots.push(m);
  return slots;
};
// A slot is done when a round was saved from 10 minutes before to 20 minutes after it. `nowMin` null = a past day.
const SLOT_BEFORE = 10;
const SLOT_AFTER = 20;
const slotStates = (slots, roundMinutes, nowMin = null) => slots.map((slot) => {
  if (roundMinutes.some((m) => m >= slot - SLOT_BEFORE && m <= slot + SLOT_AFTER)) return { slot, time: clockText(slot), state: 'done' };
  if (nowMin === null || nowMin > slot + SLOT_AFTER) return { slot, time: clockText(slot), state: 'missed' };
  return { slot, time: clockText(slot), state: nowMin >= slot - SLOT_BEFORE ? 'due' : 'later' };
});
// The day's rounds count as done once at least 90% of the slots are done (17 of 18).
const roundsTarget = (slotCount) => Math.ceil(slotCount * 0.9);
const MIN_ROUND_MINUTES = 3;

// ---- surprise doctor checks ----
// Four a working day, one random minute inside each window; stable for the day (from the date and a hidden secret).
const PING_WINDOWS = [[630, 750], [750, 870], [870, 990], [990, 1100]];
const PING_ANSWER_MINUTES = 10;
const pingTimes = (day, secret) => PING_WINDOWS.map(([from, to], index) => {
  const hash = crypto.createHash('sha256').update(`${day}|${secret}|${index}`).digest();
  return from + (hash.readUInt32BE(0) % (to - from));
});
// later | active | answered | missed. `answeredAt` minutes or null; `nowMin` null = a past day.
const pingState = (time, answeredAt, nowMin = null) => {
  if (answeredAt !== null && answeredAt !== undefined) return 'answered';
  if (nowMin === null || nowMin > time + PING_ANSWER_MINUTES) return 'missed';
  return nowMin >= time ? 'active' : 'later';
};

// ---- scorecard ----
const PER_DAYS = { d: 1, w: 7, m: 30.4 };
// The target for the period: a total is scaled to the days in the period; an average is used as it is.
const periodTarget = (kpi, days) => (kpi.kind === 'sum' ? (Number(kpi.target) * days) / (PER_DAYS[kpi.per] || 1) : Number(kpi.target));
const kpiScore = (value, target, dir) => {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return null;
  const v = Number(value); const t = Number(target);
  let attainment;
  if (dir === 'down') attainment = t === 0 ? (v === 0 ? 1 : 0) : v <= t ? 1 : t / v;
  else attainment = t === 0 ? 1 : v / t;
  return Math.round(Math.max(0, Math.min(1, attainment)) * 100);
};
// Weighted mean of the items that have a score (weights re-balance by themselves). Null when none has one.
const weightedMean = (items) => {
  const scored = items.filter((i) => i.score !== null && i.score !== undefined);
  const total = scored.reduce((sum, i) => sum + (Number(i.weight) || 0), 0);
  if (!scored.length || total <= 0) return null;
  return Math.round(scored.reduce((sum, i) => sum + i.score * (Number(i.weight) || 0), 0) / total);
};
const overallScore = (kpi, checklist, wKpi = 60, wChecklist = 40) => {
  if (kpi === null && checklist === null) return null;
  if (kpi === null) return checklist;
  if (checklist === null) return kpi;
  return Math.round((kpi * wKpi + checklist * wChecklist) / ((wKpi + wChecklist) || 1));
};
const band = (score) => (score === null || score === undefined ? { key: 'none', label: 'No data' }
  : score >= 85 ? { key: 'good', label: 'On track' } : score >= 65 ? { key: 'warn', label: 'Needs attention' } : { key: 'bad', label: 'Behind' });

// Checklist discipline over a range: daily tasks on every working day; a weekly / monthly task counts as missed only
// once its week / month is over. `isDone(task, periodKey)`. Null when nothing can be counted.
const checklistScore = (tasks, isDone, range, settings, now = today()) => {
  let done = 0; let total = 0;
  const to = range.to < now ? range.to : now;
  const days = range.from <= to ? daysIn(range.from, to) : [];
  for (const task of tasks.filter((t) => t.freq === 'd')) {
    for (const day of days) {
      if (!isWorkingDay(day, settings)) continue;
      total += 1; if (isDone(task, periodKey('d', day))) done += 1;
    }
  }
  for (const freq of ['w', 'm']) {
    const keys = [...new Set(days.map((day) => periodKey(freq, day)))];
    for (const task of tasks.filter((t) => t.freq === freq)) {
      for (const key of keys) {
        const ended = freq === 'w' ? addDays(key.slice(1), 6) < now : monthEnd(`${key}-01`) < now;
        if (isDone(task, key)) { done += 1; total += 1; } else if (ended) total += 1;
      }
    }
  }
  return total ? Math.round((done / total) * 100) : null;
};

// Review rhythm: due when there is none, when the last is older than 33 days, or a weekly check-in older than 9 days.
const reviewDue = (last, now = today()) => {
  if (!last) return { due: true, text: 'No review yet' };
  const age = daysBetween(last.date, now);
  if (age > 33) return { due: true, text: `Overdue (${age} days)` };
  if (last.type === 'weekly' && age > 9) return { due: true, text: 'Check-in due' };
  return { due: false, text: `Last ${last.date}` };
};
const appraisalStance = (avg) => (avg === null ? 'No decision yet' : avg >= 85 ? 'Strong case for an increment' : avg >= 65 ? 'Partial case: fix 2 to 3 KPIs and review in 30 days' : 'Not yet: improvement plan and review in 30 days');

module.exports = {
  minutesNow, clockText, minutesOf, mondayOf, periodKey, monthStart, monthEnd, isWorkingDay, daysIn,
  PERIODS, periodRange, previousRange, checkProof, spotCheckReason, BURST_SECONDS,
  roundSlots, slotStates, roundsTarget, MIN_ROUND_MINUTES, SLOT_BEFORE, SLOT_AFTER,
  PING_WINDOWS, PING_ANSWER_MINUTES, pingTimes, pingState,
  PER_DAYS, periodTarget, kpiScore, weightedMean, overallScore, band, checklistScore, reviewDue, appraisalStance,
};
