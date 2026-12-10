import { Link } from 'react-router-dom';
import { AlertTriangle, Info, Power } from 'lucide-react';
import Badge from '../../components/ui/Badge.jsx';
import { STATUS } from '../constants.js';

// The small pieces every HR page is built from, so the HR system looks like one thing.
export const inputClass = 'w-full min-w-0 rounded-lg border border-cardline bg-white px-3 py-2 text-sm text-charcoal outline-none transition placeholder:text-charcoal/35 focus:border-sage focus:ring-2 focus:ring-sage/15 disabled:bg-offwhite-100 disabled:text-charcoal/50';

export function PageHeader({ title, icon: Icon, eyebrow = 'HR system', children, actions }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-sage">{eyebrow}</p>
        <h1 className="mt-1 flex items-center gap-2.5 font-display text-2xl font-extrabold tracking-tight text-charcoal">
          {Icon && <Icon size={21} aria-hidden="true" className="shrink-0 text-teal-700" />}{title}
        </h1>
        {children && <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-charcoal/65">{children}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

// A titled white panel.
export function Panel({ title, hint, action, children, className = '' }) {
  return (
    <section className={`rounded-[14px] border border-[#E8DFCB] bg-white shadow-card ${className}`}>
      {(title || action) && (
        <div className="flex items-start justify-between gap-3 border-b border-[#F0E8D8] px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <h2 className="font-display text-[15px] font-bold text-charcoal">{title}</h2>
            {hint && <p className="mt-0.5 text-xs leading-relaxed text-charcoal/55">{hint}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}

// One number with its name. `to` makes the whole tile a link.
export function StatTile({ label, value, hint, icon: Icon, to, alert = false }) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-charcoal/60">{label}</p>
        {Icon && <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${alert ? 'bg-[#FFF1E6] text-[#C2410C]' : 'bg-[#E9EFE9] text-teal-700'}`}><Icon size={16} aria-hidden="true" /></span>}
      </div>
      <p className="mt-2 font-display text-[28px] font-extrabold leading-none tracking-tight text-charcoal">{value}</p>
      {hint && <p className="mt-2 text-xs leading-snug text-charcoal/55">{hint}</p>}
    </>
  );
  const className = 'block rounded-[14px] border border-[#E8DFCB] bg-white p-4 shadow-card';
  return to ? <Link to={to} className={`${className} transition hover:border-sage/60 hover:shadow-md`}>{body}</Link> : <div className={className}>{body}</div>;
}

// Initials on a quiet tint; the tint follows the name so a person keeps theirs.
const TINTS = ['bg-[#DCEBE6] text-teal-800', 'bg-[#F3E7CF] text-[#6B4E16]', 'bg-[#E7E3F4] text-[#44307E]', 'bg-[#F6DFD6] text-[#7A3320]', 'bg-[#DDE8D6] text-[#35532F]'];
const SIZES = { sm: 'h-8 w-8 text-[11px]', md: 'h-10 w-10 text-[13px]', lg: 'h-16 w-16 text-xl' };
export function Avatar({ name = '', size = 'md' }) {
  const words = String(name).trim().split(/\s+/).filter(Boolean);
  const initials = ((words[0]?.[0] || '') + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase() || '?';
  const tint = TINTS[[...String(name)].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % TINTS.length];
  return <span aria-hidden="true" className={`flex shrink-0 items-center justify-center rounded-full font-display font-bold ${SIZES[size]} ${tint}`}>{initials}</span>;
}

export const StatusPill = ({ status }) => <Badge tone={STATUS[status]?.tone || 'default'}>{STATUS[status]?.label || status}</Badge>;
// Which business system the person works in.
export const SystemChip = ({ name }) => <span className="inline-flex items-center whitespace-nowrap rounded-md border border-cardline bg-offwhite-100 px-1.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wide text-charcoal/65">{name}</span>;

// How much of the profile is filled.
export function Progress({ percent, className = '' }) {
  const done = percent >= 100;
  return (
    <span className={`flex items-center gap-2 ${className}`}>
      <span className="h-1.5 min-w-[48px] flex-1 overflow-hidden rounded-full bg-[#EFE8D8]" role="img" aria-label={`Profile ${percent}% filled`}>
        <span className={`block h-full rounded-full ${done ? 'bg-[#2F7D55]' : 'bg-teal-600'}`} style={{ width: `${Math.max(percent, 4)}%` }} />
      </span>
      <span className="w-9 shrink-0 text-right text-xs font-semibold tabular-nums text-charcoal/70">{percent}%</span>
    </span>
  );
}

const NOTICE = {
  info: { icon: Info, className: 'border-[#D8E3DC] bg-[#EFF4F0] text-charcoal' },
  warn: { icon: AlertTriangle, className: 'border-[#F1D9B5] bg-[#FDF4E3] text-[#6B4E16]' },
  error: { icon: AlertTriangle, className: 'border-[#EBC4BD] bg-[#FBECE9] text-[#8C3B2E]' },
  good: { icon: Info, className: 'border-[#CFE3D5] bg-[#EAF4ED] text-[#1F6B41]' },
};
export function Notice({ tone = 'info', children, action, role }) {
  const { icon: Icon, className } = NOTICE[tone] || NOTICE.info;
  return (
    <div role={role || (tone === 'error' ? 'alert' : 'status')} className={`flex flex-col gap-2 rounded-xl border px-3.5 py-3 text-sm sm:flex-row sm:items-center ${className}`}>
      <span className="flex min-w-0 flex-1 items-start gap-2.5"><Icon size={16} aria-hidden="true" className="mt-0.5 shrink-0" /><span className="min-w-0 leading-relaxed">{children}</span></span>
      {action && <span className="shrink-0">{action}</span>}
    </div>
  );
}

export const Loading = ({ children = 'Loading...' }) => <p className="py-6 text-sm text-charcoal/55" role="status">{children}</p>;
export const Empty = ({ children }) => <p className="rounded-xl border border-dashed border-cardline px-4 py-8 text-center text-sm text-charcoal/55">{children}</p>;

// A form field: label, the control, and a line of help under it.
export function Field({ label, hint, required, children, className = '' }) {
  return (
    <label className={`block min-w-0 ${className}`}>
      <span className="mb-1 block text-[12.5px] font-semibold text-charcoal">{label}{required && <span className="text-[#8C3B2E]"> *</span>}</span>
      {children}
      {hint && <span className="mt-1 block text-[11.5px] leading-snug text-charcoal/55">{hint}</span>}
    </label>
  );
}

// A name with its value, for read-only details.
export function Detail({ label, children }) {
  const empty = children === '' || children === null || children === undefined || children === false;
  return (
    <div className="min-w-0">
      <dt className="text-[11.5px] font-semibold uppercase tracking-wide text-charcoal/50">{label}</dt>
      <dd className={`mt-0.5 break-words text-sm ${empty ? 'text-charcoal/40' : 'text-charcoal'}`}>{empty ? 'Not filled' : children}</dd>
    </div>
  );
}

// Shown to the HR team while the Super Admin has the HR system switched off.
export function SystemOff({ message }) {
  return (
    <div className="mx-auto mt-10 max-w-md rounded-[14px] border border-[#E8DFCB] bg-white p-6 text-center shadow-card">
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#F3EEE2] text-charcoal/60"><Power size={22} aria-hidden="true" /></span>
      <h1 className="mt-3 font-display text-lg font-bold text-charcoal">The HR system is switched off</h1>
      <p className="mt-1.5 text-sm leading-relaxed text-charcoal/65">{message || 'Ask the Super Admin to switch it on.'} Nothing is lost: everything shows again when it is switched on.</p>
    </div>
  );
}

// Tabs kept in the page address (?tab=...), so a link can open a page on the right tab.
// tabs: [{ key, label, count? }]. Returns the open tab's key through `value` / `onChange` (see useTab).
export function Tabs({ tabs, value, onChange }) {
  return (
    <div role="tablist" className="-mx-1 flex gap-1 overflow-x-auto border-b border-[#E8DFCB] px-1">
      {tabs.map((tab) => {
        const on = tab.key === value;
        return (
          <button key={tab.key} type="button" role="tab" aria-selected={on} onClick={() => onChange(tab.key)}
            className={`-mb-px flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-[13px] font-semibold transition ${on ? 'border-teal-700 text-teal-800' : 'border-transparent text-charcoal/60 hover:text-charcoal'}`}>
            {tab.label}
            {tab.count > 0 && <span className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-bold leading-none ${tab.alert ? 'bg-[#F97316] text-white' : on ? 'bg-teal-700 text-white' : 'bg-[#EFE8D8] text-charcoal/70'}`}>{tab.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

// A count tile that is a button (the sample's "Today" tiles). tone: good | warn | bad | ''.
export function TodayTile({ label, value, sub, tone = '', onClick, to }) {
  const edge = { good: 'border-l-4 border-l-[#2F7D55]', warn: 'border-l-4 border-l-[#D9A441]', bad: 'border-l-4 border-l-[#C2410C]' }[tone] || '';
  const body = (<><span className="text-xs font-semibold text-charcoal/60">{label}</span><span className="font-display text-2xl font-extrabold leading-tight tabular-nums text-charcoal">{value}</span>{sub && <span className="text-[11.5px] leading-snug text-charcoal/60">{sub}</span>}</>);
  const className = `flex flex-col gap-0.5 rounded-xl border border-[#E8DFCB] bg-white p-3 text-left shadow-card transition ${edge} ${onClick || to ? 'hover:border-sage/60' : ''}`;
  if (to) return <Link to={to} className={className}>{body}</Link>;
  if (onClick) return <button type="button" onClick={onClick} className={className}>{body}</button>;
  return <div className={className}>{body}</div>;
}

// A small table with the app's look. columns: [{ key, label, align?, render? }]
export function DataTable({ columns, rows, rowKey = (row) => row.id, onRowClick, empty = 'Nothing here yet.' }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <div className="overflow-x-auto rounded-xl border border-[#E8DFCB] bg-white">
      <table className="w-full min-w-[36rem] text-left text-[13px]">
        <thead className="bg-offwhite-100/80 text-[11px] font-bold uppercase tracking-wide text-charcoal/55">
          <tr>{columns.map((col) => <th key={col.key} scope="col" className={`px-3 py-2.5 ${col.align === 'right' ? 'text-right' : ''}`}>{col.label}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-[#F0E8D8]">
          {rows.map((row, index) => (
            <tr key={rowKey(row, index)} onClick={onRowClick ? () => onRowClick(row) : undefined} className={onRowClick ? 'cursor-pointer hover:bg-offwhite-100/70' : ''}>
              {columns.map((col) => <td key={col.key} className={`px-3 py-2.5 align-top text-charcoal ${col.align === 'right' ? 'text-right tabular-nums' : ''}`}>{col.render ? col.render(row) : (row[col.key] ?? '')}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
