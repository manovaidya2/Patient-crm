import { useState } from 'react';
import { MessageSquarePlus } from 'lucide-react';
import api from '../../api/axios.js';
import Button from '../ui/Button.jsx';
import DictationButton from '../ui/DictationButton.jsx';

const TOPICS = { advice: 'Query / advice being followed', medicine: 'Stopped medicine started again', other: 'Other' };
const EXAMPLE = {
  advice: 'e.g. At FU-02 the mother asked about ghee at night — check that it is given daily',
  medicine: 'e.g. M3 was stopped for 5 days (fever) — check that it is started again',
  other: 'What to confirm on the call',
};
const input = 'mt-1 w-full rounded-lg border border-cardline bg-white px-2.5 py-1.5 text-[13px] outline-none focus:border-sage';
const pad = (n) => String(n).padStart(2, '0');
const dayText = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// Tomorrow, or the day after when tomorrow is a Wednesday (clinic closed).
const nextDay = () => { const d = new Date(); d.setDate(d.getDate() + 1); if (d.getDay() === 3) d.setDate(d.getDate() + 1); return dayText(d); };

// A query follow-up made by hand (the earlier "short follow-up"): what to confirm on a call — what the parents asked
// about at a follow-up is being done, a stopped medicine was started again, or anything else. It gets the call (call
// time, reschedule, call details) and the confirmation; no form. onDone(session) gets the new session.
export default function QueryFollowupForm({ patientId, phase, fromSession = null, fromCode = '', topics = TOPICS, onDone, onCancel }) {
  const [topic, setTopic] = useState('advice');
  const [note, setNote] = useState('');
  const [day, setDay] = useState(nextDay);
  const [callAt, setCallAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    if (note.trim().length < 3) { setError('Write what to confirm on the call'); return; }
    const when = callAt ? new Date(callAt) : new Date(`${day}T12:00:00`);
    if (!callAt && !day) { setError('Choose the day of the call'); return; }
    if (when.getDay() === 3) { setError('The clinic is closed on Wednesday — choose another day'); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post(`/care/patients/${patientId}/query`, {
        phase, topic, note, dueDate: day, ...(callAt ? { callAt: new Date(callAt).toISOString() } : {}), ...(fromSession ? { fromSession } : {}),
      });
      onDone?.(data.session);
    } catch (e) { setError(e.response?.data?.message || 'Could not make the query follow-up'); }
    finally { setBusy(false); }
  };
  return (
    <div className="space-y-3 rounded-lg border border-[#C02669]/25 bg-[#FFF8FB] p-3">
      <p className="flex items-center gap-1.5 text-[12.5px] font-bold text-[#8A1C4F]"><MessageSquarePlus size={15} />New query follow-up · Phase {phase}{fromCode ? ` · from ${fromCode}` : ''}</p>
      <p className="text-[12px] text-charcoal/65">A call to confirm one thing with the parents. It has only the call (call time, call details) and the confirmation — no form.</p>
      {error && <p role="alert" className="text-[12.5px] font-semibold text-[#8A1C25]">{error}</p>}
      <div>
        <p className="text-[12px] font-bold">What to confirm</p>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {Object.entries(topics).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={topic === key} onClick={() => setTopic(key)} className={`rounded-full border px-3 py-1 text-[12px] font-semibold ${topic === key ? 'border-[#C02669] bg-[#C02669] text-white' : 'border-cardline bg-white text-charcoal/75'}`}>{label}</button>
          ))}
        </div>
      </div>
      <div className="text-[12px] font-bold">
        <span>Note <span className="text-[#B4232F]">*</span></span>
        <div className="relative">
          <textarea rows={3} maxLength={1000} className={`${input} pr-12`} placeholder={EXAMPLE[topic] || EXAMPLE.other} value={note} onChange={(e) => setNote(e.target.value)} />
          <DictationButton value={note} onChange={setNote} className="absolute bottom-2 right-2" />
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-[12px] font-bold">Day of the call<input type="date" className={input} value={day} min={dayText(new Date())} disabled={Boolean(callAt)} onChange={(e) => setDay(e.target.value)} /></label>
        <label className="text-[12px] font-bold">Call time (optional)<input type="datetime-local" className={input} value={callAt} onChange={(e) => setCallAt(e.target.value)} /></label>
      </div>
      <div className="flex justify-end gap-2">
        {onCancel && <Button size="sm" variant="outline" disabled={busy} onClick={onCancel}>Cancel</Button>}
        <Button size="sm" disabled={busy} onClick={submit}><MessageSquarePlus size={14} className="mr-1 inline" />{busy ? 'Saving…' : 'Make query follow-up'}</Button>
      </div>
    </div>
  );
}
