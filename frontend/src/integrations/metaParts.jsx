// Small parts shared by the Meta pages (the added lead forms, the leads, and the dialog where forms are chosen).
export const inputClass = 'w-full min-w-0 rounded-md border border-cardline bg-white px-3 py-2 text-sm text-charcoal outline-none focus:border-sage focus:ring-2 focus:ring-sage/15';
export const dateTime = (value) => (value ? new Date(value).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
export const dateOnly = (value) => (value ? new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
export const number = (value) => (Number(value) || 0).toLocaleString('en-IN');
export const plural = (n, one, many = `${one}s`) => `${number(n)} ${Number(n) === 1 ? one : many}`;

// "just now", "12 min ago", "3 hours ago", "2 days ago", "5 months ago"
export const ago = (value, now = Date.now()) => {
  if (!value) return '';
  const minutes = Math.max(0, Math.floor((now - new Date(value).getTime()) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} month${months === 1 ? '' : 's'} ago`;
  const years = Math.floor(days / 365) || 1;
  return `${years} year${years === 1 ? '' : 's'} ago`;
};

// What a lead form is for: decides which system sees its leads.
export const PURPOSES = ['sales', 'hiring', 'other'];
const PURPOSE = {
  sales: { label: 'Sales', className: 'bg-teal-700/10 text-teal-800' },
  hiring: { label: 'Hiring', className: 'bg-[#D9B66F]/30 text-charcoal' },
  other: { label: 'Other', className: 'bg-charcoal/10 text-charcoal/75' },
};
export const purposeLabel = (key) => PURPOSE[key]?.label || 'Not set';
export function PurposePill({ purpose }) {
  const item = PURPOSE[purpose];
  return <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${item ? item.className : 'bg-charcoal/5 text-charcoal/50'}`}>{item ? item.label : 'Not set'}</span>;
}

// Meta's status of a lead form, in plain words. A running form needs no label; the others say what they are.
const FORM_STATUS = {
  ARCHIVED: ['Archived at Meta', 'bg-charcoal/10 text-charcoal/65'],
  DELETED: ['Deleted at Meta', 'bg-[#8C3B2E]/10 text-[#8C3B2E]'],
  DRAFT: ['Draft', 'bg-[#D9B66F]/30 text-charcoal'],
};
export const formStatusLabel = (status) => FORM_STATUS[status]?.[0] || '';
export function FormStatusPill({ status }) {
  const item = FORM_STATUS[status];
  if (!item) return null;
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${item[1]}`}>{item[0]}</span>;
}

export const platformLabel = (platform) => (platform === 'ig' ? 'Instagram' : platform === 'fb' ? 'Facebook' : platform || '');
