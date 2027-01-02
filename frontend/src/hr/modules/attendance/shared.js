// Shared bits of the Attendance & Leave and Payroll pages.
import { ATTENDANCE_CODES } from '../../constants.js';

export const CODE_STYLE = {
  P: 'bg-[#E6F2EA] text-[#1F6B41]',
  L: 'bg-[#FBF0DC] text-[#7C5B2E]',
  H: 'bg-[#FBF0DC] text-[#7C5B2E]',
  A: 'bg-[#FDE2E1] text-[#9F1D1D]',
  U: 'bg-[#FDE2E1] text-[#9F1D1D]',
  V: 'bg-[#EFE9FA] text-[#4C2F8F]',
  W: 'bg-[#F3EEE2] text-charcoal/55',
  O: 'bg-[#F3EEE2] text-charcoal/55',
};
// The codes HR sets by hand. Leave (V paid, U unpaid) is chosen by its leave type: see StatusSelect.jsx.
export const WORK_CODES = ['P', 'L', 'H'];
export const AWAY_CODES = ['A', 'W', 'O'];
export const HAND_CODES = [...WORK_CODES, ...AWAY_CODES];
export const codeName = (code) => ATTENDANCE_CODES[code] || 'Not marked';
export const thisMonth = (today) => today.slice(0, 7);
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthLabel = (month) => (month ? `${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}` : '');
export const days = (n) => `${n} day${n === 1 ? '' : 's'}`;
// 495 -> '8 h 15 min'
export const hoursText = (minutes) => (minutes === null || minutes === undefined ? '' : `${Math.floor(minutes / 60)} h ${String(Math.round(minutes) % 60).padStart(2, '0')} min`);
export const FLAG_TEXT = { long_lunch: 'Long lunch', long_tea: 'Long tea break', short_hours: 'Short hours', auto_end: 'Day ended by the system' };
// A day worked under the full-day hours of HR Settings (asked 2026-12-19: at least 8 hours, else shown in red to HR).
export const isUnderHours = (mark) => Boolean(mark?.flags?.includes('short_hours'));
export const flagText = (flag, rules) => (flag === 'short_hours' && rules?.fullDayHours ? `Under ${rules.fullDayHours} hours` : FLAG_TEXT[flag] || flag);
export const flagTone = (flag) => (flag === 'short_hours' || flag === 'auto_end' ? 'danger' : 'amber');
// An Absent day with no Start (marked by HR or by the system at the day's close): its times stay shut until the
// status is changed. An Absent the rules gave a day that has times (a very late start) keeps its times open.
export const isTimelessAbsent = (mark) => Boolean(mark && mark.code === 'A' && (!mark.inTime || mark.regularised));
// A file the browser downloads: rows of cells -> CSV (opens in Excel).
export const downloadCsv = (name, rows) => {
  const cell = (value) => { const text = String(value ?? ''); return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text; };
  const blob = new Blob([`﻿${rows.map((row) => row.map(cell).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
