import { AlertTriangle, Info, Power } from 'lucide-react';

// The small pieces the Sales system's own pages are built from.
export const inputClass = 'w-full min-w-0 rounded-lg border border-cardline bg-white px-3 py-2 text-sm text-charcoal outline-none transition placeholder:text-charcoal/35 focus:border-sage focus:ring-2 focus:ring-sage/15 disabled:bg-offwhite-100 disabled:text-charcoal/50';

export function PageHeader({ title, icon: Icon, children, actions }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-sage">Sales system</p>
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
export function Panel({ title, hint, children }) {
  return (
    <section className="rounded-[14px] border border-[#E8DFCB] bg-white shadow-card">
      {title && (
        <div className="border-b border-[#F0E8D8] px-4 py-3.5 sm:px-5">
          <h2 className="font-display text-[15px] font-bold text-charcoal">{title}</h2>
          {hint && <p className="mt-0.5 text-xs leading-relaxed text-charcoal/55">{hint}</p>}
        </div>
      )}
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}

const NOTICE = {
  info: { icon: Info, className: 'border-[#D8E3DC] bg-[#EFF4F0] text-charcoal' },
  warn: { icon: AlertTriangle, className: 'border-[#F1D9B5] bg-[#FDF4E3] text-[#6B4E16]' },
  error: { icon: AlertTriangle, className: 'border-[#EBC4BD] bg-[#FBECE9] text-[#8C3B2E]' },
  good: { icon: Info, className: 'border-[#CFE3D5] bg-[#EAF4ED] text-[#1F6B41]' },
};
export function Notice({ tone = 'info', children, action }) {
  const { icon: Icon, className } = NOTICE[tone] || NOTICE.info;
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex flex-col gap-2 rounded-xl border px-3.5 py-3 text-sm sm:flex-row sm:items-center ${className}`}>
      <span className="flex min-w-0 flex-1 items-start gap-2.5"><Icon size={16} aria-hidden="true" className="mt-0.5 shrink-0" /><span className="min-w-0 leading-relaxed">{children}</span></span>
      {action && <span className="shrink-0">{action}</span>}
    </div>
  );
}

export const Loading = ({ children = 'Loading...' }) => <p className="py-6 text-sm text-charcoal/55" role="status">{children}</p>;

// A form field: label, the control, and a line of help under it.
export function Field({ label, hint, required, children }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-[12.5px] font-semibold text-charcoal">{label}{required && <span className="text-[#8C3B2E]"> *</span>}</span>
      {children}
      {hint && <span className="mt-1 block text-[11.5px] leading-snug text-charcoal/55">{hint}</span>}
    </label>
  );
}

const TINTS = ['bg-[#DCEBE6] text-teal-800', 'bg-[#F3E7CF] text-[#6B4E16]', 'bg-[#E7E3F4] text-[#44307E]', 'bg-[#F6DFD6] text-[#7A3320]', 'bg-[#DDE8D6] text-[#35532F]'];
export function Avatar({ name = '' }) {
  const words = String(name).trim().split(/\s+/).filter(Boolean);
  const initials = ((words[0]?.[0] || '') + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase() || '?';
  const tint = TINTS[[...String(name)].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % TINTS.length];
  return <span aria-hidden="true" className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full font-display text-[13px] font-bold ${tint}`}>{initials}</span>;
}

// Shown to the Sales team while the Super Admin has the Sales system switched off.
export function SystemOff({ message }) {
  return (
    <div className="mx-auto mt-10 max-w-md rounded-[14px] border border-[#E8DFCB] bg-white p-6 text-center shadow-card">
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#F3EEE2] text-charcoal/60"><Power size={22} aria-hidden="true" /></span>
      <h1 className="mt-3 font-display text-lg font-bold text-charcoal">The Sales system is switched off</h1>
      <p className="mt-1.5 text-sm leading-relaxed text-charcoal/65">{message || 'Ask the Super Admin to switch it on.'} Nothing is lost: everything shows again when it is switched on.</p>
    </div>
  );
}
