import { useEffect, useState } from 'react';
import { CalendarClock, Copy, MessageCircle } from 'lucide-react';
import api from '../../api/axios.js';
import Button from '../ui/Button.jsx';
import Modal from '../ui/Modal.jsx';
import { fmtDay } from './careUi.js';

const input = 'mt-1 w-full rounded-lg border border-cardline bg-white px-2.5 py-1.5 text-[13px] outline-none focus:border-sage';
const whenText = (value) => new Date(value).toLocaleString('en-IN', { weekday: 'long', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });

// Set the call time of a session right from the worklist (asked 2026-12-04): the date & time, and the tick that the
// WhatsApp message with that date & time was sent to the parents. onSaved(session) after it is saved.
export default function SetCallTimeModal({ session, onClose, onSaved }) {
  const [at, setAt] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => { setAt(session?.dueDay ? `${session.dueDay}T11:00` : ''); setSent(false); setError(''); setCopied(false); }, [session]);
  if (!session) return null;
  const what = session.kindLabel || 'session';
  const message = at ? `Namaste, ${session.patientName} ka ${what} ${whenText(at)} par hai. Kripya is samay call ke liye available rahein. — Manovaidya` : '';
  const copy = async () => {
    try { await navigator.clipboard.writeText(message); setCopied(true); } catch { setError('Could not copy — select the message and copy it'); }
  };
  const save = async () => {
    if (!at) { setError('Choose the date and time'); return; }
    if (new Date(at).getDay() === 3) { setError('The clinic is closed on Wednesday — choose another day'); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.patch(`/care/sessions/${session.id}/call`, { callAt: new Date(at).toISOString(), whatsappSent: sent });
      onSaved?.(data.session);
    } catch (e) { setError(e.response?.data?.message || 'Could not set the call time'); }
    finally { setBusy(false); }
  };
  return (
    <Modal open onClose={() => !busy && onClose?.()} title={`Set call time · ${session.code}`}>
      <div className="space-y-3">
        <p className="text-[13px] text-charcoal/75"><b className="text-charcoal">{session.patientName}</b> · {session.patientCode} · Phase {session.phase}<span className="block text-[12px] text-charcoal/55">{session.title} · due {fmtDay(session.targetDate)}</span></p>
        {error && <p role="alert" className="text-[12.5px] font-semibold text-[#8A1C25]">{error}</p>}
        <label className="block text-[12px] font-bold">Date &amp; time of the call<input type="datetime-local" className={input} value={at} onChange={(e) => { setAt(e.target.value); setCopied(false); }} /></label>
        {message && (
          <div className="rounded-lg border border-cardline bg-[#F7FBF8] px-3 py-2 text-[12.5px]">
            <p className="flex items-center justify-between gap-2 text-[11px] font-bold uppercase text-charcoal/55"><span className="flex items-center gap-1"><MessageCircle size={13} />WhatsApp message</span>
              <button type="button" onClick={copy} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-bold normal-case text-[#1F5F4A] hover:bg-[#EEF3F0]"><Copy size={12} />{copied ? 'Copied' : 'Copy'}</button>
            </p>
            <p className="mt-1 text-charcoal/80">{message}</p>
          </div>
        )}
        <label className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-[13px] font-semibold ${sent ? 'border-[#1F5F4A]/50 bg-[#F2F7F4] text-charcoal' : 'border-[#FDBA74] bg-[#FFF7ED] text-[#9A3412]'}`}>
          <input type="checkbox" checked={sent} onChange={(e) => setSent(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#1F5F4A]" />
          <span>WhatsApp message sent to the parents with this date &amp; time<span className="block text-[11.5px] font-normal text-charcoal/60">Not sent yet? Leave it unticked — it can be ticked later from the worklist.</span></span>
        </label>
        <div className="flex justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button disabled={busy || !at} onClick={save}><CalendarClock size={14} className="mr-1 inline" />{busy ? 'Saving…' : 'Set call time'}</Button>
        </div>
      </div>
    </Modal>
  );
}
