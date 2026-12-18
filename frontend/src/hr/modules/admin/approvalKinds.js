// The kinds of decision the HR Admin takes, in the order of the tabs (Approvals, and HR's My Requests).
export const KINDS = [
  { key: 'request', label: 'Hiring requests', dot: 'bg-[#3B7FA8]' },
  { key: 'ad', label: 'Hiring ads', dot: 'bg-[#5B6BC4]' },
  { key: 'payroll', label: 'Payroll', dot: 'bg-[#2F7D55]' },
  { key: 'fnf', label: 'Full & Final', dot: 'bg-[#D9A441]' },
  { key: 'increment', label: 'Salary changes', dot: 'bg-[#7A5BC4]' },
  { key: 'probation', label: 'Probation', dot: 'bg-[#C0762F]' },
  { key: 'pip', label: 'Performance', dot: 'bg-[#B42318]' },
];
export const kindOf = (key) => KINDS.find((k) => k.key === key) || { key, label: 'Other', dot: 'bg-charcoal/40' };
