import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, FileText, Lock, Send } from 'lucide-react';
import api from '../../api/axios.js';
import Modal from '../../components/ui/Modal.jsx';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import { Field, Notice, inputClass } from './HrUi.jsx';
import { formatClock, formatDay, formatStamp } from '../constants.js';
import { errorText } from '../useHr.js';

const STATUS_TONE = { Pending: 'orange', Approved: 'green', Rejected: 'danger', Cancelled: 'inactive' };
const STATUS_WORD = { Pending: 'Waiting for HR', Approved: 'Approved', Rejected: 'Not approved', Cancelled: 'Taken back' };
const range = (l) => `${formatDay(l.from, { day: 'numeric', month: 'short' })}${l.to !== l.from ? ` to ${formatDay(l.to, { day: 'numeric', month: 'short' })}` : ''}`;
const dayWord = (n) => (n === 0.5 ? 'half day' : `${n} day${n === 1 ? '' : 's'}`);
const blank = (today, type) => ({ kind: 'leave', type, from: today, to: today, shortWhen: 'late', shortTime: '', reason: '', file: null });
// What a person can ask for (asked 2026-12-17): a casual leave, a half day of it, or a short leave.
const KINDS = [['leave', 'Leave', 'Full day'], ['half', 'Half day', 'Half a casual leave'], ['short', 'Short leave', 'Come late or leave early']];
const whatOf = (l) => (l.kind === 'short' ? `Short leave · ${formatDay(l.from, { day: 'numeric', month: 'short' })} · ${l.shortWhen === 'late' ? 'coming in by' : 'leaving at'} ${formatClock(l.shortTime)}` : `${l.typeName || l.type}${l.halfDay ? ' (half day)' : ''} · ${range(l)}`);

const openForm = async (id) => {
  try { const { data } = await api.get(`/hr/self/leaves/${id}/form`, { responseType: 'blob', skipCache: true }); window.open(URL.createObjectURL(data), '_blank', 'noopener'); } catch { /* nothing more to show */ }
};

// "My leaves", next to My day on every staff member's own panel (asked 2026-12-17): their leave balance, their
// requests and HR's answers, and "Ask for leave" with a photo of the filled leave form. Asking closes for the month
// after the set casual leave days (HR Settings) until HR opens it for them. Hidden where My day is hidden.
export default function MyLeaves({ dark = false }) {
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(() => api.get('/hr/self/leaves', { skipCache: true }).then(({ data: body }) => setData(body)).catch(() => setData(null)), []);
  useEffect(() => {
    load();
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [load]);

  if (!data?.enabled) return null;
  const waiting = data.leaves.filter((l) => l.status === 'Pending').length;
  const { block } = data;
  const show = () => { setOpen(true); setForm(null); setError(''); setNotice(''); load(); };
  const balanceOf = (code) => data.balances.find((b) => b.code === code);

  const submit = async (event) => {
    event.preventDefault();
    if (!form.file) { setError('Add a photo of the filled leave form.'); return; }
    setBusy(true); setError('');
    const body = new FormData();
    const single = form.kind !== 'leave';
    body.append('kind', form.kind === 'short' ? 'short' : 'leave');
    body.append('type', form.type);
    body.append('from', form.from);
    body.append('to', single ? form.from : form.to);
    body.append('halfDay', String(form.kind === 'half'));
    if (form.kind === 'short') { body.append('shortWhen', form.shortWhen); body.append('shortTime', form.shortTime); }
    body.append('reason', form.reason);
    body.append('form', form.file);
    try {
      await api.post('/hr/self/leaves', body);
      setForm(null); setNotice('Sent to HR. Their answer shows here.');
      await load();
    } catch (err) { setError(errorText(err, 'The request could not be sent. Try again.')); } finally { setBusy(false); }
  };
  const takeBack = async (leave) => {
    setBusy(true); setError(''); setNotice('');
    try { await api.post(`/hr/self/leaves/${leave.id}/cancel`); setNotice('Request taken back.'); await load(); }
    catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };

  const chosen = form ? balanceOf(form.type) : null;
  const button = dark ? 'border-offwhite-100/20 bg-teal-900 text-offwhite-100 hover:bg-teal-800' : 'border-cardline bg-white text-charcoal shadow-card hover:bg-offwhite-200';

  return (
    <>
      <button type="button" onClick={show} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold ${button}`}>
        {block.blocked ? <Lock size={13} aria-hidden="true" className="text-[#B45309]" /> : <CalendarDays size={13} aria-hidden="true" />}
        My leaves
        {waiting > 0 && <span className="rounded-full bg-[#FBF0DC] px-1.5 text-[11px] text-[#7C5B2E]">{waiting} waiting</span>}
      </button>

      <Modal open={open} onClose={() => !busy && setOpen(false)} title={form ? 'Ask for leave' : 'My leaves'} className="max-w-lg">
        {form ? (
          <form onSubmit={submit} className="space-y-4">
            <div role="radiogroup" aria-label="What do you need" className="grid grid-cols-3 gap-2">
              {KINDS.map(([key, label, sub]) => (
                <button key={key} type="button" role="radio" aria-checked={form.kind === key} onClick={() => setForm({ ...form, kind: key, to: form.from })}
                  className={`rounded-xl border px-2 py-2 text-center ${form.kind === key ? 'border-sage bg-sage/10 ring-2 ring-sage/20' : 'border-cardline bg-white hover:bg-offwhite-200'}`}>
                  <span className="block text-sm font-bold text-charcoal">{label}</span>
                  <span className="block text-[11px] leading-tight text-charcoal/55">{sub}</span>
                </button>
              ))}
            </div>
            {form.kind !== 'short' && data.types.length > 1 && (
              <Field label="Leave type" required>
                <select className={inputClass} required value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                  {data.types.map((t) => <option key={t.code} value={t.code}>{t.name}{t.paid === false ? ' (unpaid)' : ''}</option>)}
                </select>
              </Field>
            )}
            {form.kind !== 'short' && chosen && chosen.left !== null && <p className="-mt-1 text-xs text-charcoal/65">{chosen.name}: {chosen.left} day{chosen.left === 1 ? '' : 's'} left ({chosen.accrued} earned this year, {chosen.used} used{chosen.pending ? `, ${chosen.pending} waiting` : ''}). One a month; the year starts again in January.</p>}
            <div className="grid grid-cols-2 gap-3">
              <Field label={form.kind === 'leave' ? 'From' : 'Date'} required><input className={inputClass} type="date" required min={form.kind === 'short' ? data.today : data.earliest} value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value, to: form.kind !== 'leave' || e.target.value > form.to ? e.target.value : form.to })} /></Field>
              {form.kind === 'leave' && <Field label="To" required><input className={inputClass} type="date" required min={form.from} value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} /></Field>}
            </div>
            {form.kind === 'short' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="I will" required>
                    <select className={inputClass} value={form.shortWhen} onChange={(e) => setForm({ ...form, shortWhen: e.target.value, shortTime: '' })}>
                      <option value="late">Come in late</option>
                      <option value="early">Leave early</option>
                    </select>
                  </Field>
                  <Field label={form.shortWhen === 'late' ? 'Coming in by' : 'Leaving at'} required>
                    <input className={inputClass} type="time" required value={form.shortTime} onChange={(e) => setForm({ ...form, shortTime: e.target.value })}
                      min={form.shortWhen === 'late' ? data.short.shiftStart : data.short.earlyFrom} max={form.shortWhen === 'late' ? data.short.lateUntil : data.short.shiftEnd} />
                  </Field>
                </div>
                <p className="-mt-1 text-xs text-charcoal/65">
                  {form.shortWhen === 'late' ? `Come in before ${formatClock(data.short.lateUntil)}; later it is a half day.` : `Leave from ${formatClock(data.short.earlyFrom)}; earlier it is a half day.`}
                  {` ${data.short.free} short leave${data.short.free === 1 ? ' is' : 's are'} free each month; after that each one cuts ${data.short.cut === 0.25 ? 'a quarter' : data.short.cut} of a day's pay.`}
                </p>
              </>
            )}
            <Field label="Reason" required><textarea className={`${inputClass} min-h-[64px]`} required maxLength={500} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field>
            <Field label="Photo of the filled leave form" required hint="A photo (JPG, PNG) or a PDF, up to 10 MB.">
              <input className={`${inputClass} file:mr-3 file:rounded-md file:border-0 file:bg-offwhite-200 file:px-2.5 file:py-1 file:text-xs file:font-bold`} type="file" required accept="image/*,application/pdf" onChange={(e) => setForm({ ...form, file: e.target.files?.[0] || null })} />
            </Field>
            <p className="text-xs text-charcoal/55">{form.kind === 'leave' ? 'Weekly offs and holidays inside the dates are not counted. ' : ''}HR approves or says no; you see the answer here.</p>
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => { setForm(null); setError(''); }} disabled={busy}>Back</Button>
              <Button type="submit" disabled={busy}><Send size={14} />{busy ? 'Sending...' : 'Send to HR'}</Button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            {notice && <Notice tone="good">{notice}</Notice>}
            {error && <Notice tone="error">{error}</Notice>}
            {block.blocked
              ? <Notice tone="warn"><b>Asking for leave is closed for {block.label}.</b> You have {dayWord(block.used)} of {block.typeName} this month ({block.limit} allowed). Ask HR to open it for you.</Notice>
              : block.unblocked && <Notice tone="good">HR ({block.unblocked.byName}) opened asking for leave for you in {block.label}.</Notice>}

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {data.balances.map((b) => (
                <div key={b.code} className="rounded-xl border border-cardline bg-white px-3 py-2">
                  <p className="truncate text-[11px] font-semibold text-charcoal/60">{b.name}</p>
                  <p className="text-lg font-bold text-charcoal">{b.left === null ? b.used : b.left}<span className="ml-1 text-[11px] font-semibold text-charcoal/50">{b.left === null ? 'used' : 'left'}</span></p>
                </div>
              ))}
            </div>

            <Button className="w-full justify-center" disabled={block.blocked} onClick={() => { setError(''); setNotice(''); setForm(blank(data.today, data.types[0]?.code || '')); }}>
              <CalendarDays size={15} />Ask for leave
            </Button>

            <div>
              <p className="mb-2 text-[12.5px] font-bold uppercase tracking-wide text-charcoal/45">My requests</p>
              {!data.leaves.length && <p className="rounded-xl border border-dashed border-cardline px-4 py-6 text-center text-sm text-charcoal/55">No leave asked for yet.</p>}
              <ul className="divide-y divide-[#F0E8D8]">
                {data.leaves.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-start gap-2 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-charcoal">{whatOf(l)} {l.kind !== 'short' && <span className="font-normal text-charcoal/60">({dayWord(l.halfDay ? 0.5 : l.days)})</span>}</p>
                      <p className="text-xs text-charcoal/60">
                        {[l.reason, l.decidedByName ? `${l.status === 'Approved' ? 'Approved' : 'Answered'} by ${l.decidedByName}, ${formatStamp(l.decidedAt)}` : '', l.decisionNote ? `"${l.decisionNote}"` : '', !l.selfApplied && l.requestedByName ? `recorded by ${l.requestedByName}` : ''].filter(Boolean).join(' · ')}
                      </p>
                      {l.hasForm && <button type="button" onClick={() => openForm(l.id)} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline"><FileText size={12} aria-hidden="true" />See the form</button>}
                    </div>
                    <span className="flex items-center gap-1.5">
                      <Badge tone={STATUS_TONE[l.status]}>{STATUS_WORD[l.status]}</Badge>
                      {l.status === 'Pending' && l.selfApplied && <Button size="sm" variant="outline" disabled={busy} onClick={() => takeBack(l)}>Take back</Button>}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
