// Daily Work & Reports: the pieces every page uses (times, state pills, the day picker, the day's log).
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, FileText, Flag, Pencil } from 'lucide-react';
import Badge from '../components/ui/Badge.jsx';
import Button from '../components/ui/Button.jsx';
import { Section } from '../components/ui/Layout.jsx';
import { PAGES } from '../components/PendingWork.jsx';
import { PATIENT_ACCESS_ROLES, ROLES } from '../constants/roles.js';

const IST = 'Asia/Kolkata';
const istDay = (value) => new Date(new Date(value).getTime() + 330 * 60000).toISOString().slice(0, 10);
const isDayOnly = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const field = 'rounded-lg border border-cardline bg-white px-2.5 py-2 text-[13px] text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20';
export const fieldLabel = 'mb-1 block text-[12px] font-semibold text-charcoal';
export const alertBox = 'rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-[13px] font-medium text-[#9F1D1D]';
export const noteBox = 'rounded-xl border border-[#E8DFCB] bg-[#FBF7ED] px-4 py-3 text-[13px] font-medium text-charcoal';

// Every time on these pages is India time, whatever the computer is set to.
export const timeOf = (value) => (value ? new Date(value).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: IST }) : '');
// The year is written only when it is not this year.
export const dateOf = (value) => { if (!value) return ''; const d = new Date(value); return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(istDay(d).slice(0, 4) === istDay(new Date()).slice(0, 4) ? {} : { year: 'numeric' }), timeZone: IST }); };
export const whenOf = (value) => (value ? `${dateOf(value)}, ${timeOf(value)}` : '');
export const clockLabel = (hhmm = '') => {
  const [h, m] = String(hhmm).split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm;
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};
// 'HH:MM' in India of a moment, for a time field.
export const clockOf = (value = new Date()) => new Date(new Date(value).getTime() + 330 * 60000).toISOString().slice(11, 16);
export const todayIst = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
// A plan is a day ('YYYY-MM-DD') or a moment.
export const planOf = (due) => (isDayOnly(due) ? dateOf(`${due}T12:00:00+05:30`) : whenOf(due));
// Done at `at`, planned for `due`: on time, early or how late.
export const againstPlan = (due, at) => {
  if (!due || !at) return null;
  if (isDayOnly(due)) {
    const days = Math.round((Date.parse(istDay(at)) - Date.parse(due)) / 86400000);
    return days > 0 ? { late: true, text: `${plural(days, 'day')} late` } : { late: false, text: days < 0 ? `${plural(-days, 'day')} early` : 'On time' };
  }
  const seconds = (new Date(at) - new Date(due)) / 1000;
  return seconds > 900 ? { late: true, text: `${duration(seconds)} late` } : { late: false, text: 'On time' };
};
export const dayLabel =(day, options = {}) => (day ? new Date(`${day}T12:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: IST, ...options }) : '');
export const shortDay = (day) => dayLabel(day, { weekday: undefined, month: 'short' });
export const addDays = (day, n) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const duration = (seconds) => {
  if (!seconds) return '';
  if (seconds < 60) return `${Math.round(seconds)} sec`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
  const hours = Math.round(minutes / 60);
  return `${Math.floor(hours / 24)} d${hours % 24 ? ` ${hours % 24} h` : ''}`;
};
export const lateText = (minutes = 0) => `${duration(minutes * 60) || 'just'} late`;
export const messageOf = (error, fallback) => error?.response?.data?.message || fallback;

// How an end-of-day report stands: the same words on every screen.
export const EOD_STATES = {
  none: ['–', 'inactive'],
  off: ['Day off, not needed', 'inactive'],
  leave: ['On leave', 'amber'],
  due: ['Not due yet', 'inactive'],
  not_sent: ['Not sent', 'danger'],
  waiting: ['Waiting for check', 'orange'],
  returned: ['Sent back', 'danger'],
  verified: ['Verified', 'green'],
};
export const StatePill = ({ state }) => { const [label, tone] = EOD_STATES[state] || EOD_STATES.due; return <Badge tone={tone}>{label}</Badge>; };
export const DAY_TONE = { verified: 'bg-[#E6F2EA] text-[#1F6B41]', waiting: 'bg-[#FFF1E6] text-[#C2410C]', returned: 'bg-[#FDE2E1] text-[#9F1D1D]', not_sent: 'bg-[#9F1D1D] text-white', leave: 'bg-[#FBF0DC] text-[#7C5B2E]', off: 'bg-[#F3EEE2] text-charcoal/40', none: 'bg-white text-charcoal/30', due: 'bg-white text-charcoal/70' };
export const DAY_WORD = { verified: 'verified', waiting: 'waiting for check', returned: 'sent back', not_sent: 'not sent', leave: 'on leave', off: 'day off', none: 'before the start', due: 'not due yet' };

export function Tabs({ tabs, value, onChange, label }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto border-b border-[#E8DFCB] print:hidden">
      {tabs.map(([key, text, count]) => (
        <button key={key} type="button" role="tab" aria-selected={value === key} onClick={() => onChange(key)} className={`-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-[13.5px] font-bold transition ${value === key ? 'border-sage text-charcoal' : 'border-transparent text-charcoal/55 hover:text-charcoal'}`}>
          {text}{count > 0 && <span className="rounded-full bg-[#FFF1E6] px-2 text-[11px] text-[#C2410C]">{count > 99 ? '99+' : count}</span>}
        </button>
      ))}
    </div>
  );
}
export function Chip({ on, children, ...rest }) {
  return <button type="button" aria-pressed={on} className={`rounded-full border px-3 py-1.5 text-[12px] font-bold transition ${on ? 'border-charcoal bg-charcoal text-white' : 'border-cardline bg-white text-charcoal hover:bg-[#FBF7ED]'}`} {...rest}>{children}</button>;
}

const stepButton = 'flex h-9 w-9 items-center justify-center rounded-lg border border-cardline bg-white text-charcoal transition hover:bg-[#FBF7ED] disabled:cursor-not-allowed disabled:opacity-40';
// Previous day, a date, next day. Days after today cannot be picked.
export function DayPicker({ day, today, min, onChange }) {
  return (
    <div className="flex items-center gap-1.5 print:hidden">
      <button type="button" aria-label="Previous day" className={stepButton} disabled={Boolean(min) && day <= min} onClick={() => onChange(addDays(day, -1))}><ChevronLeft size={16} /></button>
      <input type="date" aria-label="Day" value={day} min={min} max={today} onChange={(e) => e.target.value && e.target.value <= today && onChange(e.target.value)} className="h-9 rounded-lg border border-cardline bg-white px-2.5 text-[13px] font-semibold text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20" />
      <button type="button" aria-label="Next day" className={stepButton} disabled={day >= today} onClick={() => onChange(addDays(day, 1))}><ChevronRight size={16} /></button>
      {day !== today && <Button variant="outline" size="sm" onClick={() => onChange(today)}>Today</Button>}
    </div>
  );
}

// The CRM page of a record is a link only for a role that can open that page.
const OPENS = [
  ['/admin/patients/', PATIENT_ACCESS_ROLES],
  ['/admin/medicine-jobs/', [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT, ROLES.IN_TRANSIT, ROLES.ASSISTANT_DOCTOR]],
  ['/admin/purchase-orders/', [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR, ROLES.POST_COUNSELOR, ROLES.IN_TRANSIT]],
  ['/admin/enquiries', [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR, ROLES.SALES_TEAM, ROLES.RECEPTIONIST, ROLES.POST_COUNSELOR, ROLES.IN_TRANSIT, ROLES.MEDICINE_DEPARTMENT, ROLES.ASSISTANT_DOCTOR]],
  ['/admin/care-schedule/', [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR, ROLES.ASSISTANT_DOCTOR]],
];
export const canOpen = (href, role) => Boolean(href) && OPENS.some(([start, roles]) => href.startsWith(start) && roles.includes(role));
export const Subject = ({ href, role, children }) => (canOpen(href, role) ? <Link to={href} className="font-semibold text-charcoal underline decoration-cardline underline-offset-2 hover:decoration-sage">{children}</Link> : <span className="font-semibold text-charcoal">{children}</span>);

// ---- The checker's flag on one entry ----
// 'green' correct | 'red' wrong or sent back | 'again' sent back and sent again, so look once more | '' no flag
export const flagOf = (mark) => (!mark ? '' : mark.flag === 'green' ? 'green' : mark.resentAt ? 'again' : 'red');
const FLAG_WORD = { green: 'green flag', red: 'red flag', again: 'sent again, check it', '': 'no flag yet' };
const FLAG_COLOR = { green: 'text-[#1F6B41]', red: 'text-[#B42318]', again: 'text-[#F97316]', '': 'text-charcoal/40' };
export const FLAG_ROW = { green: '', red: 'bg-[#FEF2F2] shadow-[inset_4px_0_0_#B42318]', again: 'bg-[#FFF7ED] shadow-[inset_4px_0_0_#F97316]', '': '' };

// `check` is there only for someone who may check the report: { selected, toggle(ids, on), flag(keys, flag, note) }.
// The flag is one button; pressing it opens the choice of green or red. Everyone else only sees a flag that was set.
export function FlagButton({ name, mark, check, open, onToggle }) {
  const flag = flagOf(mark); const by = mark?.byName ? `, by ${mark.byName}` : '';
  const icon = <Flag size={15} fill={flag ? 'currentColor' : 'none'} aria-hidden="true" />;
  if (!check) return flag ? <span role="img" aria-label={`${FLAG_WORD[flag]}${by}`} title={`${FLAG_WORD[flag]}${by}`} className={`p-1.5 ${FLAG_COLOR[flag]}`}>{icon}</span> : null;
  return <button type="button" aria-expanded={open} aria-label={`Flag (${FLAG_WORD[flag]}): ${name}`} title={flag ? `${FLAG_WORD[flag]}${by}. Press to change.` : 'Set a green or a red flag'} onClick={onToggle} className={`rounded-md p-1.5 hover:bg-[#F3EEE2] ${FLAG_COLOR[flag]} ${flag ? '' : 'print:hidden'}`}>{icon}</button>;
}
// The choice under the entry. Red is saved at once; its reason can be written right after.
export function FlagChoice({ id, mark, check, onClose }) {
  const flag = flagOf(mark);
  const [reason, setReason] = useState(false);
  const [note, setNote] = useState('');
  const pick = (next) => { check.flag([id], next); if (next === 'red') { setNote(mark?.note && flag === 'red' ? mark.note : ''); setReason(true); } else onClose(); };
  const option = 'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-bold transition';
  if (reason) {
    return (
      <form className="mt-2 flex flex-wrap items-center gap-2 print:hidden" onSubmit={(e) => { e.preventDefault(); if (note.trim()) check.flag([id], 'red', note.trim()); onClose(); }}>
        <input aria-label="What is wrong with this entry" autoFocus value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }} maxLength={500} placeholder="What is wrong? (optional)" className={`${field} min-w-[180px] flex-1 py-1.5`} />
        <Button type="submit" variant="danger" size="sm" disabled={!note.trim()}>Save reason</Button>
        <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>
      </form>
    );
  }
  return (
    <div role="group" aria-label="Choose a flag" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }} className="mt-2 flex flex-wrap items-center justify-end gap-2 print:hidden">
      <button type="button" autoFocus aria-pressed={flag === 'green'} onClick={() => pick('green')} className={`${option} border-[#A7D3B8] bg-[#F6FBF7] text-[#1F6B41] hover:bg-[#E6F2EA]`}><Flag size={14} fill="currentColor" aria-hidden="true" />Green, correct</button>
      <button type="button" aria-pressed={flag === 'red'} onClick={() => pick('red')} className={`${option} border-[#FCA5A5] bg-[#FEF2F2] text-[#9F1D1D] hover:bg-[#FDE2E1]`}><Flag size={14} fill="currentColor" aria-hidden="true" />Red, wrong</button>
      {flag && <button type="button" onClick={() => pick('')} className={`${option} border-cardline bg-white text-charcoal hover:bg-[#FBF7ED]`}>Remove flag</button>}
    </div>
  );
}
// What a red flag says, in words. A green one needs none.
export function MarkLine({ mark }) {
  const flag = flagOf(mark);
  if (!flag || flag === 'green') return null;
  return <p className={`mt-1 text-[12.5px] font-semibold ${flag === 'again' ? 'text-[#C2410C]' : 'text-[#9F1D1D]'}`}>{mark.back ? 'Sent back' : 'Red flag'} by {mark.byName}{mark.note ? `: ${mark.note}` : ''}{flag === 'again' ? ' (sent again, waiting for a new check)' : ''}</p>;
}
// For the checker, on an entry with a red flag: turn it into a Red Flag (a mistake on the person's record), once.
export function RaiseRed({ id, label, check }) {
  if (!check?.raise) return null;
  const raised = check.raisedFor(id);
  if (raised) return <p className="mt-1 text-[12px] font-semibold text-[#9F1D1D] print:hidden">Red Flag raised: {raised}</p>;
  return <button type="button" onClick={() => check.raise(id, label)} className="mt-1 text-[12px] font-semibold text-[#9F1D1D] underline decoration-[#FCA5A5] underline-offset-2 hover:decoration-[#9F1D1D] print:hidden">Make it a Red Flag (a mistake on the record)</button>;
}
export const SelectBox = ({ name, checked, onChange }) => <label className="-my-1 flex shrink-0 cursor-pointer p-1 print:hidden"><input type="checkbox" aria-label={name} checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 cursor-pointer accent-[#657B6C]" /></label>;
export function SelectAll({ ids, check }) {
  const all = ids.every((id) => check.selected.has(id));
  return <label className="mb-1.5 inline-flex cursor-pointer items-center gap-2 px-3 text-[12.5px] font-semibold text-charcoal print:hidden"><input type="checkbox" checked={all} onChange={() => check.toggle(ids, !all)} className="h-4 w-4 cursor-pointer accent-[#657B6C]" />Select all {ids.length}</label>;
}

const GOOD_TAGS = ['connected', 'done', 'passed', 'treatment bought', 'with proof photo', 'approved', 'on time', 'outgoing', 'incoming'];
const BAD_TAGS = ['sent back (hold)', 'cancelled', 'missed', 'marked not ok', 'no proof photo', 'after the deadline', 'rejected'];
const tagTone = (tag) => (GOOD_TAGS.includes(tag) ? 'green' : BAD_TAGS.includes(tag) ? 'danger' : 'default');

// The whole way of a query on one line: raised (who, when), given to, answered, closed, and what is still missing.
export function Steps({ steps = [] }) {
  if (!steps.length) return null;
  return (
    <ol className="mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-[12px]">
      {steps.map((s, i) => (
        <li key={`${s.what}-${i}`} className={s.open ? 'font-semibold text-[#C2410C]' : 'text-charcoal/65'}>
          {i > 0 && <span aria-hidden="true" className="mr-1.5 text-charcoal/35">›</span>}
          <span className={s.open ? '' : 'font-semibold text-charcoal/85'}>{s.what}</span>{s.by ? ` by ${s.by}` : ''}{s.at ? `, ${whenOf(s.at)}` : ''}
        </li>
      ))}
    </ol>
  );
}

// Proof of work entered by hand or of a given task: the photos and files, or the written details, or that it is missing.
const SERVER = (import.meta.env?.VITE_API_URL || 'http://localhost:5000/api').replace(/\/api\/?$/, '');
export function Proof({ files = [], written = false, onRemove }) {
  if (!files.length) return written ? <Badge tone="green">Proof: written details</Badge> : <Badge tone="danger">No proof given</Badge>;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <span className="text-[11.5px] font-semibold text-[#1F6B41]">Proof:</span>
      {files.map((f, i) => (
        <span key={f.url} className="inline-flex items-center gap-1">
          <a href={`${SERVER}${f.url}`} target="_blank" rel="noreferrer" title={f.name || 'Open the proof'} className="inline-flex items-center gap-1 rounded-md border border-cardline bg-white text-[11.5px] font-semibold text-charcoal hover:border-sage">
            {String(f.mime).startsWith('image/') ? <img src={`${SERVER}${f.url}`} alt={`Proof ${i + 1}${f.name ? `: ${f.name}` : ''}`} loading="lazy" className="h-12 w-12 rounded-md object-cover" /> : <span className="inline-flex items-center gap-1 px-2 py-1"><FileText size={13} />{f.name || 'PDF file'}</span>}
          </a>
          {onRemove && <button type="button" onClick={() => onRemove(f.url)} className="text-[12px] font-semibold text-[#9F1D1D] hover:underline">Remove</button>}
        </span>
      ))}
    </span>
  );
}
// The same rule as the server: a photo or a file, or the details in words (not only the name of the work again).
export const PROOF_HELP = 'Proof is needed: add a photo or PDF, or write the details of what you did (10 letters or more). Any one of the two is enough.';
const plain = (text) => String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();
export const hasProof = ({ files = 0, note = '', what = '' }) => files > 0 || (plain(note).length >= 10 && plain(note) !== plain(what));

// One row = one piece of work. The columns open when the list itself is wide enough (it may sit beside a side column);
// on a phone the same facts stand below each other with their names.
const COLUMNS = '[@container(min-width:700px)]:grid [@container(min-width:700px)]:grid-cols-[76px_minmax(0,1.1fr)_minmax(0,1.9fr)_minmax(0,1.5fr)_minmax(0,1fr)] [@container(min-width:700px)]:gap-x-3';
const NARROW_LABEL = '[@container(min-width:700px)]:hidden';

function Came({ row }) {
  // Reports made before the moment itself was kept have only how long it waited and after what.
  const came = row.came || (row.wait && row.at ? new Date(new Date(row.at).getTime() - row.wait * 1000) : null);
  const what = row.cameWhat || (row.came ? '' : row.since);
  return (
    <>
      {came && <span className="block text-charcoal"><span className="text-charcoal/60">Came</span> {whenOf(came)}{what && <span className="block text-[11.5px] text-charcoal/60">{what}</span>}</span>}
      {row.due && <span className="block text-charcoal"><span className="text-charcoal/60">Planned for</span> {planOf(row.due)}</span>}
      {row.began && <span className="block text-charcoal"><span className="text-charcoal/60">Started</span> {whenOf(row.began)}</span>}
    </>
  );
}
function HowLong({ row }) {
  const plan = againstPlan(row.due, row.at);
  return (
    <>
      {row.took ? <span className="block font-bold text-charcoal">Took {duration(row.took)}</span> : null}
      {row.wait ? <span className="block text-charcoal/75">Was pending {duration(row.wait) || 'under a minute'}</span> : null}
      {plan && <span className={`block font-semibold ${plan.late ? 'text-[#9F1D1D]' : 'text-[#1F6B41]'}`}>{plan.text}</span>}
      {row.late && !plan?.late && <span className="block font-semibold text-[#9F1D1D]">After the first deadline</span>}
    </>
  );
}

function LogRow({ row, mark, role, check, onEdit }) {
  const [asking, setAsking] = useState(false);
  const name = [row.what, row.title].filter(Boolean).join(' '); const selected = Boolean(check?.selected.has(row.id));
  const hasCame = row.came || row.wait || row.due || row.began;
  const hasLong = row.took || row.wait || row.due;
  return (
    <li className={`flex gap-2 px-2 py-2.5 ${FLAG_ROW[flagOf(mark)] || (selected ? 'bg-[#FBF7ED]' : '')}`}>
      {check?.edit && <SelectBox name={`Select: ${name}`} checked={selected} onChange={(on) => check.toggle([row.id], on)} />}
      <div className="relative min-w-0 flex-1">
        <div className={COLUMNS}>
          <span className="block text-[12.5px] tabular-nums"><span className={`${NARROW_LABEL} text-charcoal/60`}>Done </span><span className="font-bold text-charcoal">{timeOf(row.at) || '–'}</span> <span className={`text-[11.5px] text-charcoal/60 [@container(min-width:700px)]:block`}>{dateOf(row.at)}</span></span>
          <span className="flex min-w-0 flex-wrap items-center gap-1.5 self-start">
            <span className="text-[13px] font-bold text-charcoal">{row.what}</span>
            {row.tag && !String(row.what).toLowerCase().startsWith(row.tag.toLowerCase()) && <Badge tone={tagTone(row.tag)}>{row.tag}</Badge>}
          </span>
          <span className="block min-w-0 break-words text-[13px]">
            {row.title && <Subject href={row.href} role={role}>{row.title}</Subject>}
            {row.detail && <span className="block text-[12px] text-charcoal/65">{row.detail}</span>}
            <Steps steps={row.steps} />
            {row.key === 'self.work' && <span className="block text-[11.5px] text-charcoal/50">Entered by hand{row.enteredAt ? `, ${whenOf(row.enteredAt)}` : ''}</span>}
            {PROVEN.includes(row.key) && <span className="mt-1 block"><Proof files={row.proof} written={row.proofText ?? hasProof({ note: row.detail, what: row.what })} /></span>}
          </span>
          <span className={`block min-w-0 break-words text-[12px] ${hasCame ? 'mt-1' : 'hidden'} [@container(min-width:700px)]:mt-0 [@container(min-width:700px)]:block`}>{hasCame ? <Came row={row} /> : <span className="text-charcoal/35">–</span>}</span>
          <span className="flex items-start justify-between gap-2 text-[12px]">
            <span className="min-w-0">{hasLong ? <HowLong row={row} /> : <span className={`hidden text-charcoal/35 [@container(min-width:700px)]:inline`}>–</span>}</span>
            <span className="absolute -top-1 right-0 flex shrink-0 gap-1 [@container(min-width:700px)]:static [@container(min-width:700px)]:-mt-1">
              {onEdit && row.key === 'self.work' && <button type="button" aria-label={`Change: ${row.what}`} onClick={() => onEdit(row.id.slice(5))} className="rounded-md p-1.5 text-charcoal/50 hover:bg-[#F3EEE2] hover:text-charcoal print:hidden"><Pencil size={14} /></button>}
              <FlagButton name={name} mark={mark} check={check?.edit ? check : undefined} open={asking} onToggle={() => setAsking((v) => !v)} />
            </span>
          </span>
        </div>
        <MarkLine mark={mark} />
        {['red', 'again'].includes(flagOf(mark)) && <RaiseRed id={row.id} label={[row.what, row.title].filter(Boolean).join(': ')} check={check} />}
        {asking && check?.edit && <FlagChoice id={row.id} mark={mark} check={check} onClose={() => setAsking(false)} />}
      </div>
    </li>
  );
}
const PROVEN = ['self.work', 'task.done']; // work that needs a proof
function Rows({ rows, marks, ...rest }) {
  const { check } = rest;
  return (
    <div className="[container-type:inline-size]">
      {check?.edit && rows.length > 1 && <SelectAll ids={[...new Set(rows.map((r) => r.id))]} check={check} />}
      <div className={check?.edit ? 'pl-8' : ''}><div className={`hidden px-2 pb-1 text-[11.5px] font-semibold text-charcoal/55 ${COLUMNS}`}><span>Done at</span><span>Work</span><span>For whom, details</span><span>When it came</span><span>How long</span></div></div>
      <ol className="divide-y divide-[#F1E9D8] border-t border-[#F1E9D8]">
        {rows.map((row, index) => <LogRow key={`${row.id}-${index}`} row={row} mark={marks.find((m) => m.key === row.id)} {...rest} />)}
      </ol>
    </div>
  );
}
const nothing = 'rounded-lg bg-[#FBF7ED] px-3 py-4 text-center text-[13px] text-charcoal/60';

// Work the CRM recorded, first to last. The chips above it are the counts of each kind of work and filter the list.
function CrmLog({ content, marks, role, check, empty }) {
  const [pick, setPick] = useState('');
  const { lines, log } = content;
  const rows = useMemo(() => log.filter((r) => r.source === 'crm'), [log]);
  const groups = useMemo(() => {
    const counts = new Map();
    for (const row of rows) counts.set(row.key, (counts.get(row.key) || 0) + 1);
    return lines.filter((l) => l.group !== 'due' && !l.noLog).map((l) => [l.key, l.label, counts.get(l.key) || 0]).filter(([, , n]) => n > 0);
  }, [lines, rows]);
  const shown = pick && groups.some(([key]) => key === pick) ? rows.filter((row) => row.key === pick) : rows;
  const missing = lines.filter((l) => l.unavailable).map((l) => l.label);
  const cut = lines.filter((l) => l.group !== 'due' && !l.noLog && l.more > 0);
  const loose = marks.filter((m) => flagOf(m) !== 'green' && !log.some((row) => row.id === m.key) && !content.routine?.some((r) => m.key === `routine:${r.item}`)); // the checklist shows its own marks
  return (
    <>
      {missing.length > 0 && <p className="mb-2 rounded-lg bg-[#FFF1E6] px-3 py-2 text-[12.5px] font-medium text-[#C2410C]">Could not be read just now, so not counted: {missing.join(', ')}.</p>}
      {loose.length > 0 && <ul className="mb-2 space-y-1 rounded-lg bg-[#FEF2F2] px-3 py-2 text-[12.5px] text-[#9F1D1D]">{loose.map((m) => <li key={m.key}><span className="font-bold">{m.label}</span> {m.back ? 'was sent back' : 'had a red flag'} by {m.byName}{m.note ? `: ${m.note}` : ''} <span className="text-charcoal/60">(changed or removed since)</span></li>)}</ul>}
      {rows.length === 0 ? <p className={nothing}>{empty}</p> : (
        <>
          {groups.length > 1 && (
            <div className="mb-2 flex flex-wrap gap-1.5 print:hidden">
              <Chip on={!pick} onClick={() => setPick('')}>All {rows.length}</Chip>
              {groups.map(([key, name, n]) => <Chip key={key} on={pick === key} onClick={() => setPick(pick === key ? '' : key)}>{name} {n}</Chip>)}
            </div>
          )}
          <Rows rows={shown} marks={marks} role={role} check={check} />
          {cut.length > 0 && <p className="mt-2 text-[12px] text-charcoal/55">Only the newest 150 are listed for: {cut.map((l) => `${l.label} (${l.count})`).join(', ')}.</p>}
        </>
      )}
    </>
  );
}

// Shows the first few of a long list, and the rest on request.
export function More({ items, first = 8, children }) {
  const [all, setAll] = useState(false);
  const left = items.length - first;
  return (
    <>
      {children(all || left <= 0 ? items : items.slice(0, first))}
      {left > 0 && <button type="button" onClick={() => setAll((v) => !v)} className="mt-1.5 px-2 text-[12.5px] font-semibold text-sage hover:underline">{all ? 'Show fewer' : `Show all ${items.length}`}</button>}
    </>
  );
}

// What was planned for the day and the queries still open, with how each one stands.
const DONE_STATES = ['done', 'accepted by reception', 'closed'];
function DueList({ lines = [], role }) {
  return lines.filter((l) => l.group === 'due' && l.items?.length).map((line) => (
    <div key={line.key} className="mt-4">
      <h4 className="mb-1 text-[12.5px] font-bold text-charcoal">{line.label} · {line.count}</h4>
      <More items={line.items}>{(items) => (
        <ul className="divide-y divide-[#F1E9D8] border-t border-[#F1E9D8]">
          {items.map((row, index) => (
            <li key={`${row.id}-${index}`} className="px-2 py-2 text-[12.5px]">
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Badge tone={DONE_STATES.includes(row.tag) ? 'green' : row.tag === 'missed' ? 'danger' : 'orange'}>{row.tag}</Badge>
                <Subject href={row.href} role={role}>{row.title}</Subject><span className="min-w-0 break-words text-charcoal/60">{row.detail}</span>
                {row.due && <span className="text-charcoal/70">planned for {planOf(row.due)}</span>}
                {row.doneAt && <span className="text-charcoal/70">done {whenOf(row.doneAt)}</span>}
              </span>
              <Steps steps={row.steps} />
            </li>
          ))}
        </ul>
      )}</More>
    </div>
  ));
}

// ---- Open work ----
export const pageName = (i) => i.step || PAGES[i.page]?.[0] || '';
const ageOf = (i) => { const days = Math.round((Date.parse(todayIst()) - Date.parse(istDay(i.due))) / 86400000); return days > 0 && !/\blate\b/.test(i.detail) ? `${i.since ? 'waiting' : 'late by'} ${plural(days, 'day')}` : ''; };
// When an open item came (it waits since then) or is planned for.
export const openWhen = (i, live = true) => (i.due ? [`${i.since ? 'Came' : 'Planned for'} ${!live || i.group !== 'today' ? dateOf(i.due) : i.dayOnly ? 'today, no time set' : timeOf(i.due)}`, live ? ageOf(i) : ''].filter(Boolean).join(', ') : 'No date set');

const PENDING_GROUPS = [['today', 'Today’s work, not done'], ['before', 'Left over from before'], ['nodate', 'No date set']];
// What stayed open: today's work, work from before and the given tasks, each on its own. `plan`: the first report of
// the day, where this list is the work to do today.
export function Pending({ pending, tasks, role, live, plan = false }) {
  const open = tasks?.openList || [];
  const known = pending && pending.list;
  return (
    <>
      {pending?.late && <p className="mb-2 rounded-lg bg-[#FBF7ED] px-3 py-2 text-[12.5px] text-charcoal/75">This report was taken late, at {timeOf(pending.late)}. The work is listed as it stood then; work that was finished after the report time is marked “done later”.</p>}
      {!pending && <p className={nothing}>What was still pending at that time was not kept.</p>}
      {pending && !known && <p className="text-[13px] text-charcoal">{pending.total} open at that time{pending.overdue ? `, ${pending.overdue} overdue` : ''}. The names were not kept in this older report.</p>}
      {known && pending.total === 0 && !open.length && <p className={nothing}>{plan ? 'There is no work to do today.' : 'Nothing is pending.'}</p>}
      {known && PENDING_GROUPS.filter(([key]) => pending[key] > 0 || (key === 'today' && pending.total > 0)).map(([key, label]) => {
        const items = pending.list.filter((i) => i.group === key);
        return (
          <div key={key} className="mt-3 first:mt-0">
            <h4 className={`mb-1 text-[12.5px] font-bold ${key === 'before' ? 'text-[#9F1D1D]' : 'text-charcoal'}`}>{plan && key === 'today' ? 'Today’s work, to do' : label} · {pending[key]}</h4>
            {items.length === 0 ? <p className="border-t border-[#F1E9D8] px-2 py-2 text-[12.5px] text-charcoal/60">Nothing of today’s work is left.</p> : (
              <More items={items} first={plan ? 12 : 6}>{(shown) => (
                <ul className="divide-y divide-[#F1E9D8] border-t border-[#F1E9D8]">
                  {shown.map((i) => <li key={`${i.page}-${i.key}`} className="px-2 py-2 text-[12.5px]"><Subject href={i.href} role={role}>{i.title}</Subject> <span className="text-charcoal/65">{[pageName(i), i.detail].filter(Boolean).join(' · ')}</span><span className="block text-[12px] text-charcoal/70">{openWhen(i, live)}{i.doneAt && <span className="ml-2 font-semibold text-[#1F6B41]">done later, at {timeOf(i.doneAt)}</span>}</span></li>)}
                </ul>
              )}</More>
            )}
            {pending[key] > items.length && <p className="px-2 text-[12px] text-charcoal/55">The oldest {items.length} are named.</p>}
          </div>
        );
      })}
      {known && pending.unlisted > 0 && <p className="mt-2 px-2 text-[12px] text-charcoal/60">{pending.unlisted} more are open on their pages.</p>}
      {pending?.unread?.length > 0 && <p className="mt-2 px-2 text-[12px] font-semibold text-[#C2410C]">Could not be read, so not counted: {pending.unread.map((page) => pageName({ page })).join(', ')}.</p>}
      {open.length > 0 && (
        <div className="mt-3">
          <h4 className="mb-1 text-[12.5px] font-bold text-charcoal">Given tasks, not done · {tasks.open}</h4>
          <ul className="divide-y divide-[#F1E9D8] border-t border-[#F1E9D8]">{open.map((t) => <li key={t.id} className="px-2 py-2 text-[12.5px]"><span className="font-semibold text-charcoal">{t.title}</span>{t.who && <span className="text-charcoal/65"> for {t.who}</span>}<span className="block text-[12px] text-charcoal/70">Given by {t.byName}, {whenOf(t.createdAt)} · to be done by {whenOf(t.dueAt)}{t.startedAt ? ' · started' : ''}</span></li>)}</ul>
        </div>
      )}
    </>
  );
}

// One day or report in four parts: the work of the CRM, the extra work, the given tasks, and what is still pending.
// `plan`: the first report of the day. It leads with the work to do today, then what is already done.
export function DayParts({ content, title, marks = [], role, check, onEdit, extraAction, extraForm, empty = 'Nothing is recorded in the CRM on this day.', live = false, showPending = true, plan = false }) {
  const extra = content.log.filter((r) => r.key === 'self.work'); const done = content.log.filter((r) => r.key === 'task.done');
  const crm = content.log.filter((r) => r.source === 'crm').length;
  const pendingPart = showPending && <Section title={plan ? 'Work to do today' : 'Still pending'}><Pending pending={content.pending} tasks={content.tasks} role={role} live={live} plan={plan} /></Section>;
  return (
    <>
      {plan && pendingPart}
      <Section title={`${title} · ${crm}`}><CrmLog content={content} marks={marks} role={role} check={check} empty={empty} /><DueList lines={content.lines} role={role} /></Section>
      <Section title={`Extra work, outside the CRM · ${extra.length}`} action={extraAction}>
        {extraForm}
        {extra.length ? <Rows rows={extra} marks={marks} role={role} check={check} onEdit={onEdit} /> : !extraForm && <p className="text-[12.5px] text-charcoal/60">No extra work was added.</p>}
      </Section>
      {done.length > 0 && <Section title={`Given tasks, done · ${done.length}`}><Rows rows={done} marks={marks} role={role} check={check} /></Section>}
      {!plan && pendingPart}
    </>
  );
}

// The day in six numbers: what was done, and what is left. `plan`: the first report of the day, which says how much
// work there is today and how much of it is done.
export function DayNumbers({ content, plan = false }) {
  const s = content.summary || {}; const p = content.pending; const a = content.activity;
  const split = p && p.before !== undefined;
  const t = content.sheet?.total; const counted = Boolean(plan && t && content.sheet.pendingKnown);
  const cells = plan ? [
    ['Today’s work', counted ? t.todo : '–', counted ? 'to do in all' : 'not kept with this report', ''],
    ['Done so far', counted ? t.done : s.done ?? 0, counted && t.pct !== null ? `${t.pct}% of today’s work` : '', ''],
    ['Still to do', counted ? t.left : '–', '', counted && t.left ? 'text-[#C2410C]' : ''],
    ['Left over from before', counted ? t.oldLeft : '–', counted && t.oldDone ? `${t.oldDone} more of it done today` : '', counted && t.oldLeft ? 'text-[#9F1D1D]' : ''],
    ['Given tasks open', s.tasksOpen ?? 0, s.tasksOverdue ? `${s.tasksOverdue} past the deadline` : '', ''],
    ['Calls', s.calls ?? 0, s.tookSec ? `${duration(s.tookSec)} recorded in all` : '', ''],
  ] : [
    ['Work done', s.done ?? 0, s.doneOld ? `${s.doneOld} of it from before` : a?.first ? `${timeOf(a.first)} to ${timeOf(a.last)}` : '', ''],
    ['Today’s work pending', split ? p.today : '–', split ? '' : p ? `${p.total} open in all` : 'not kept', split && p.today ? 'text-[#C2410C]' : ''],
    ['Pending from before', split ? p.before : '–', split && p.nodate ? `and ${p.nodate} without a date` : '', split && p.before ? 'text-[#9F1D1D]' : ''],
    ['Extra work', s.own ?? 0, duration(s.ownSec), ''],
    ['Given tasks done', s.tasksDone ?? 0, s.tasksOverdue ? `${s.tasksOverdue} past the deadline` : s.tasksOpen ? `${s.tasksOpen} still open` : '', ''],
    ['Calls', s.calls ?? 0, s.tookSec ? `${duration(s.tookSec)} recorded in all` : '', ''],
  ];
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[#E8DFCB] bg-[#E8DFCB] sm:grid-cols-3 2xl:grid-cols-6">
      {cells.map(([label, value, hint, tone]) => (
        <div key={label} className="bg-white px-3.5 py-3">
          <dt className="text-[11.5px] font-semibold text-charcoal/60">{label}</dt>
          <dd className={`font-display text-[20px] font-extrabold tabular-nums leading-tight ${tone || 'text-charcoal'}`}>{value}</dd>
          {hint && <dd className="text-[11.5px] text-charcoal/55">{hint}</dd>}
        </div>
      ))}
    </dl>
  );
}

// Prints one part of the page (or saves it as a PDF from the print window) without the menu around it.
export const printPart = (element, title) => {
  const win = element && window.open('', '_blank');
  if (!win) return false;
  const styles = [...document.querySelectorAll('link[rel="stylesheet"], style')].map((n) => n.outerHTML).join('');
  win.document.write(`<!doctype html><html><head><base href="${document.baseURI}"><meta charset="utf-8">${styles}</head><body style="background:#fff;padding:16px"><h1 style="font-weight:800;font-size:18px;margin-bottom:12px"></h1><main></main></body></html>`);
  win.document.close();
  win.document.title = title;
  win.document.querySelector('h1').textContent = title;
  win.document.querySelector('main').innerHTML = element.innerHTML;
  setTimeout(() => { win.focus(); win.print(); }, 600);
  return true;
};
