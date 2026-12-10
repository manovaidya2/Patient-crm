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
// The codes HR can set by hand (leave days come from an approved leave).
export const HAND_CODES = ['P', 'L', 'H', 'A', 'W', 'O'];
export const codeName = (code) => ATTENDANCE_CODES[code] || 'Not marked';
export const thisMonth = (today) => today.slice(0, 7);
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthLabel = (month) => (month ? `${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}` : '');
export const days = (n) => `${n} day${n === 1 ? '' : 's'}`;
