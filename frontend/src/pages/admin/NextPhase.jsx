import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck, CheckCircle2, Phone, PhoneCall, RefreshCw, Route, Search } from 'lucide-react';
import api from '../../api/axios.js';
import useApiQuery from '../../api/useApiQuery.js';
import { PageHeader } from '../../components/ui/Layout.jsx';
import Button from '../../components/ui/Button.jsx';
import Modal from '../../components/ui/Modal.jsx';
import DictationButton from '../../components/ui/DictationButton.jsx';

const VIEWS = [['due', 'To do'], ['booked', 'Booked'], ['closed', 'Not continuing'], ['all', 'All']];
const errorText = (e) => e?.response?.data?.message || e?.message || 'Something went wrong';
const input = 'mt-1 w-full rounded-lg border border-cardline bg-white px-2.5 py-1.5 text-[13px] outline-none focus:border-sage';
const fmtDay = (day) => (day ? new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');
const fmtAt = (value) => (value ? new Date(value).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const pad = (n) => String(n).padStart(2, '0');
const nowInput = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const READY_STYLE = { ready: 'bg-[#DCF0E3] text-[#166534]', later: 'bg-[#FFF7E8] text-[#7A4A06]', doctor_review: 'bg-[#EEF4FB] text-[#24476F]', not_continuing: 'bg-[#F4E4E4] text-[#7A1F2B]' };
const endText = (r) => (r.daysLeft == null ? '' : r.daysLeft > 0 ? `ends in ${r.daysLeft} day${r.daysLeft === 1 ? '' : 's'}` : r.daysLeft === 0 ? 'ends today' : `ended ${-r.daysLeft} day${r.daysLeft === -1 ? '' : 's'} ago`);
const liveText = (a) => (!a?.live ? '' : a.live.removed ? 'Removed at Reception — book again' : [a.live.date && a.live.date !== a.date ? `moved to ${fmtDay(a.live.date)}` : '', a.live.arrival, a.live.registration === 'sent' ? 'registered' : ''].filter(Boolean).join(' · '));

// "Ready for Next Phase" (asked 2026-12-05): patients whose phase's medicine ends within 10 days (or whose sessions are
// all done). The PCC calls the parents, notes whether they are ready, and books the next phase's appointment straight
// into Reception's Appointment Management. PCC (own patients), Manager and Admin.
export default function NextPhase() {
  const [view, setView] = useState('due');
  const [q, setQ] = useState('');
  const [openRow, setOpenRow] = useState(null);
  const { data, loading, error, refresh } = useApiQuery('/next-phase', { params: { view, q: q.trim() || undefined } });
  const rows = data?.rows || [];
  const counts = data?.counts || {};
  return (
    <div className="space-y-4">
      <PageHeader icon={Route} title="Ready for Next Phase"
        subtitle={`Patients whose phase's medicine ends within ${data?.windowDays || 10} days (or all its sessions are done). Call the parents, note if they are ready, and book the next phase appointment — it goes straight to Reception.`}
        actions={<Button variant="outline" size="sm" onClick={() => refresh()} aria-label="Refresh"><RefreshCw size={15} /></Button>} />
      <div className="flex flex-wrap items-center gap-2">
        {VIEWS.map(([key, label]) => (
          <button key={key} type="button" onClick={() => setView(key)} className={`rounded-full border px-3 py-1 text-[12.5px] font-bold ${view === key ? 'border-[#1F5F4A] bg-[#1F5F4A] text-white' : 'border-cardline bg-white text-charcoal/70 hover:border-[#1F5F4A]/40'}`}>
            {label}{counts[key] ? <span className="ml-1.5 rounded-full bg-black/10 px-1.5">{counts[key]}</span> : null}
          </button>
        ))}
        <label className="ml-auto flex min-w-[220px] items-center gap-2 rounded-lg border border-cardline bg-white px-2.5 py-1.5"><Search size={14} className="text-charcoal/40" /><input className="w-full bg-transparent text-[13px] outline-none" placeholder="Patient name, ID or phone" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      </div>
      <div className="overflow-hidden rounded-xl border border-cardline bg-white">
        {loading && !rows.length && <p className="px-3 py-4 text-sm text-charcoal/55">Loading...</p>}
        {error && <p className="px-3 py-4 text-sm text-[#8A1C25]">{errorText(error)}</p>}
        {!loading && !error && !rows.length && <p className="px-3 py-8 text-center text-sm text-charcoal/55">{view === 'due' ? 'No patient is near the end of their phase right now.' : 'Nothing here.'}</p>}
        {rows.map((r) => {
          const lastCall = r.calls[0];
          return (
            <button key={r.key} type="button" onClick={() => setOpenRow(r)} className="grid w-full gap-2 border-b border-cardline px-3 py-2.5 text-left transition hover:bg-[#FBF7ED] md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.1fr)_auto] md:items-center">
              <span className="min-w-0">
                <span className="block truncate text-[13.5px] font-bold text-charcoal">{r.patientName}</span>
                <span className="block text-[11.5px] text-charcoal/55">{[r.patientCode, `Phase ${r.phase} → Phase ${r.nextPhase}`, r.pccName && `PCC ${r.pccName}`].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="text-[12.5px] text-charcoal/75">
                Medicine till <b>{fmtDay(r.end)}</b>
                <span className={`block text-[11px] font-semibold ${r.daysLeft != null && r.daysLeft < 0 ? 'text-[#9F1D1D]' : 'text-[#9A5B00]'}`}>{endText(r)} · {r.sessions.open ? `${r.sessions.open} session${r.sessions.open === 1 ? '' : 's'} still open` : 'all sessions done'}</span>
              </span>
              <span className="min-w-0 text-[12px] text-charcoal/70">
                {r.appointment ? <span className="block font-semibold text-[#1F4F3D]"><CalendarCheck size={12} className="mr-1 inline" />Booked {fmtDay(r.appointment.date)}{r.appointment.time ? ` ${r.appointment.time}` : ''} · {r.appointment.mode}</span> : null}
                {r.appointment?.live && liveText(r.appointment) && <span className={`block text-[11px] ${r.appointment.live.removed ? 'font-bold text-[#9F1D1D]' : 'text-charcoal/55'}`}>{liveText(r.appointment)}</span>}
                {lastCall ? <span className="block truncate">Last call: {lastCall.label} · {fmtAt(lastCall.calledAt)}</span> : !r.appointment && <span className="block text-charcoal/45">No call yet</span>}
              </span>
              <span className="flex flex-wrap items-center gap-1.5 md:justify-end">
                {r.readiness ? <span className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-bold ${READY_STYLE[r.readiness.status] || ''}`}>{r.readiness.label}</span> : <span className="rounded-full bg-[#FFEFD6] px-2.5 py-0.5 text-[11.5px] font-bold text-[#9A5B00]">Not asked yet</span>}
              </span>
            </button>
          );
        })}
      </div>
      <p className="text-[11.5px] text-charcoal/50">A patient shows here {data?.windowDays || 10} days before the medicine of their current phase runs out (start date + the months / days supplied), or as soon as all their Care Schedule sessions are done. Once the next phase is bought (its PO), the patient leaves this list.</p>
      <PhaseModal row={openRow} data={data} onClose={() => setOpenRow(null)} onSaved={() => refresh()} />
    </div>
  );
}

function PhaseModal({ row, data, onClose, onSaved }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [current, setCurrent] = useState(row);
  const [ready, setReady] = useState({ status: '', note: '' });
  const [call, setCall] = useState({ outcome: 'connected', calledAt: nowInput(), minutes: '', note: '' });
  const [book, setBook] = useState({ date: '', time: '11:00', mode: 'Clinic Visit', note: '' });
  useEffect(() => {
    setCurrent(row); setError(''); setNotice('');
    setReady({ status: row?.readiness?.status || '', note: row?.readiness?.note || '' });
    setCall({ outcome: 'connected', calledAt: nowInput(), minutes: '', note: '' });
    setBook({ date: '', time: '11:00', mode: 'Clinic Visit', note: '' });
  }, [row?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!row || !current) return null;
  const r = current;
  const base = `/next-phase/${r.patientId}/${r.phase}`;
  const save = async (fn, done) => {
    setBusy(true); setError(''); setNotice('');
    try { const { data: res } = await fn(); setCurrent(res.row); setNotice(done); onSaved?.(); return true; }
    catch (e) { setError(errorText(e)); return false; }
    finally { setBusy(false); }
  };
  const booked = r.appointment && !r.appointment.live?.removed;
  return (
    <Modal open onClose={() => !busy && onClose()} title={`${r.patientName} · Phase ${r.phase} → Phase ${r.nextPhase}`} className="max-w-3xl">
      <div className="space-y-4 text-[13px]">
        <div className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-cardline bg-[#FAF8F2] px-3 py-2">
          <div>
            <p><Link to={`/admin/patients/${r.patientId}`} className="font-bold text-[#1F5F4A] underline">{r.patientCode}</Link>{r.age ? ` · Age ${r.age}` : ''}{r.parent ? ` · ${r.parent}` : ''}{r.pccName ? ` · PCC ${r.pccName}` : ''}</p>
            <p className="text-[12px] text-charcoal/65">Medicine till <b>{fmtDay(r.end)}</b> ({endText(r)}) · {r.covered} of {r.phaseDays} days supplied · {r.sessions.open ? `${r.sessions.open} of ${r.sessions.total} sessions still open` : `all ${r.sessions.total} sessions done`}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {r.phone && <a href={`tel:${r.phone}`} className="inline-flex items-center gap-1 rounded-lg bg-[#1F5F4A] px-2.5 py-1.5 text-[12px] font-bold text-white"><Phone size={13} />{r.phone}</a>}
            {r.alternate && <a href={`tel:${r.alternate}`} className="inline-flex items-center gap-1 rounded-lg border border-cardline bg-white px-2.5 py-1.5 text-[12px] font-bold"><Phone size={13} />{r.alternate}</a>}
          </div>
        </div>
        {error && <p role="alert" className="rounded-lg bg-[#FDF0F0] px-3 py-2 font-semibold text-[#8A1C25]">{error}</p>}
        {notice && <p role="status" className="flex items-center gap-1.5 rounded-lg bg-[#F2F7F4] px-3 py-2 font-semibold text-[#1F4F3D]"><CheckCircle2 size={14} />{notice}</p>}
        {!r.canAct && <p className="rounded-lg bg-[#FFF7E8] px-3 py-2 text-[12.5px] text-[#7A4A06]">View only — this patient's PCC (or the Manager / Admin) works it.</p>}

        {/* 1. Call details */}
        <section className="space-y-2 rounded-xl border border-cardline p-3">
          <h3 className="flex items-center gap-1.5 font-bold"><PhoneCall size={15} />Call details ({r.calls.length})</h3>
          {r.canAct && (
            <div className="space-y-2 rounded-lg bg-[#F4F8F5] p-2.5">
              <div className="flex flex-wrap gap-1.5">{Object.entries(data?.outcomes || {}).map(([key, label]) => <button key={key} type="button" aria-pressed={call.outcome === key} onClick={() => setCall({ ...call, outcome: key })} className={`rounded-full border px-2.5 py-1 text-[12px] font-semibold ${call.outcome === key ? 'border-[#1F5F4A] bg-[#1F5F4A] text-white' : 'border-cardline bg-white text-charcoal/75'}`}>{label}</button>)}</div>
              <div className="grid gap-2 sm:grid-cols-[200px_110px_1fr]">
                <label className="text-[12px] font-bold">When<input type="datetime-local" className={input} value={call.calledAt} max={nowInput()} onChange={(e) => setCall({ ...call, calledAt: e.target.value })} /></label>
                {call.outcome === 'connected' && <label className="text-[12px] font-bold">Minutes<input type="number" min="0" className={input} value={call.minutes} onChange={(e) => setCall({ ...call, minutes: e.target.value })} /></label>}
                <label className={`text-[12px] font-bold ${call.outcome === 'connected' ? '' : 'sm:col-span-2'}`}>{call.outcome === 'connected' ? 'What was talked about *' : 'Note'}
                  <div className="relative"><textarea rows={2} className={`${input} pr-11`} value={call.note} onChange={(e) => setCall({ ...call, note: e.target.value })} placeholder="e.g. Mother says speech better; wants to continue; asked about fees" /><DictationButton value={call.note} onChange={(v) => setCall({ ...call, note: v })} className="absolute bottom-2 right-2" /></div>
                </label>
              </div>
              <div className="flex justify-end"><Button size="sm" disabled={busy} onClick={async () => { if (await save(() => api.post(`${base}/calls`, { ...call, calledAt: new Date(call.calledAt).toISOString() }), 'Call saved')) setCall({ outcome: 'connected', calledAt: nowInput(), minutes: '', note: '' }); }}>Save call</Button></div>
            </div>
          )}
          {r.calls.length ? (
            <ul className="divide-y divide-cardline rounded-lg border border-cardline">
              {r.calls.map((c) => <li key={c.id} className="px-3 py-1.5"><b className={c.connected ? 'text-[#1F4F3D]' : 'text-[#9A5B00]'}>{c.label}</b>{c.minutes != null ? ` · ${c.minutes} min` : ''} · <span className="text-charcoal/55">{fmtAt(c.calledAt)} · {c.byName}</span>{c.note && <p className="whitespace-pre-line text-charcoal/80">{c.note}</p>}</li>)}
            </ul>
          ) : <p className="text-charcoal/50">No call recorded yet.</p>}
        </section>

        {/* 2. Ready for the next phase? */}
        <section className="space-y-2 rounded-xl border border-cardline p-3">
          <h3 className="font-bold">Ready for the next phase?</h3>
          {r.readiness && <p className="text-[12px] text-charcoal/60">Now: <b className="text-charcoal">{r.readiness.label}</b> · {r.readiness.byName} · {fmtAt(r.readiness.at)}{r.readiness.note ? ` — ${r.readiness.note}` : ''}</p>}
          {r.canAct && (
            <>
              <div className="flex flex-wrap gap-1.5">{Object.entries(data?.readiness || {}).map(([key, label]) => <button key={key} type="button" aria-pressed={ready.status === key} onClick={() => setReady({ ...ready, status: key })} className={`rounded-full border px-2.5 py-1 text-[12px] font-semibold ${ready.status === key ? 'border-[#1F5F4A] bg-[#1F5F4A] text-white' : 'border-cardline bg-white text-charcoal/75'}`}>{label}</button>)}</div>
              <label className="block text-[12px] font-bold">Details{ready.status && ready.status !== 'ready' ? ' *' : ''}
                <div className="relative"><textarea rows={2} className={`${input} pr-11`} value={ready.note} onChange={(e) => setReady({ ...ready, note: e.target.value })} placeholder="What the parents said, what is pending (doctor review, fees, travel …)" /><DictationButton value={ready.note} onChange={(v) => setReady({ ...ready, note: v })} className="absolute bottom-2 right-2" /></div>
              </label>
              <div className="flex justify-end"><Button size="sm" disabled={busy || !ready.status} onClick={() => save(() => api.post(`${base}/readiness`, ready), 'Saved')}>Save</Button></div>
            </>
          )}
        </section>

        {/* 3. Book the next phase's appointment (straight to Reception's Appointment Management) */}
        <section className="space-y-2 rounded-xl border border-cardline p-3">
          <h3 className="flex items-center gap-1.5 font-bold"><CalendarCheck size={15} />Next phase appointment</h3>
          {booked ? (
            <div className="rounded-lg bg-[#F2F7F4] px-3 py-2">
              <p className="font-bold text-[#1F4F3D]">Booked: {fmtDay(r.appointment.date)}{r.appointment.time ? ` · ${r.appointment.time}` : ''} · {r.appointment.mode} · {r.appointment.appointmentCode}</p>
              <p className="text-[12px] text-charcoal/60">By {r.appointment.byName} · {fmtAt(r.appointment.at)}{r.appointment.note ? ` — ${r.appointment.note}` : ''}</p>
              {liveText(r.appointment) && <p className="text-[12px] text-charcoal/70">At Reception: {liveText(r.appointment)}</p>}
              <p className="mt-1 text-[11.5px] text-charcoal/50">It is in Reception's Appointment Management on that date as an existing patient ({r.patientCode}). A change of date is done there.</p>
            </div>
          ) : r.canAct && r.readiness?.status !== 'not_continuing' ? (
            <div className="space-y-2">
              {r.appointment?.live?.removed && <p className="font-semibold text-[#9F1D1D]">The earlier booking ({fmtDay(r.appointment.date)}) was removed at Reception — book again.</p>}
              <div className="grid gap-2 sm:grid-cols-3">
                <label className="text-[12px] font-bold">Date *<input type="date" className={input} value={book.date} onChange={(e) => setBook({ ...book, date: e.target.value })} /></label>
                <label className="text-[12px] font-bold">Time told to the parents<input type="time" className={input} value={book.time} onChange={(e) => setBook({ ...book, time: e.target.value })} /></label>
                <label className="text-[12px] font-bold">Mode<select className={input} value={book.mode} onChange={(e) => setBook({ ...book, mode: e.target.value })}>{(data?.modes || ['Clinic Visit', 'Online']).map((m) => <option key={m}>{m}</option>)}</select></label>
              </div>
              <label className="block text-[12px] font-bold">Note for Reception<input className={input} maxLength={400} value={book.note} onChange={(e) => setBook({ ...book, note: e.target.value })} placeholder="e.g. Father will come with the child; fee discussed" /></label>
              <div className="flex justify-end"><Button disabled={busy || !book.date} onClick={() => {
                if (new Date(`${book.date}T12:00:00`).getDay() === 3) { setError('The clinic is closed on Wednesday — choose another day'); return; }
                save(() => api.post(`${base}/book`, book), 'Booked — it is in Reception\'s Appointment Management');
              }}><CalendarCheck size={14} className="mr-1 inline" />Book Phase {r.nextPhase} appointment</Button></div>
            </div>
          ) : <p className="text-charcoal/50">{r.readiness?.status === 'not_continuing' ? 'Marked "Not continuing" — change it above to book.' : 'Not booked yet.'}</p>}
        </section>

        {r.log?.length > 0 && (
          <details className="rounded-xl border border-cardline p-3">
            <summary className="cursor-pointer font-bold">History ({r.log.length})</summary>
            <ul className="mt-2 space-y-1 text-[12px]">{r.log.map((l, i) => <li key={i}><span className="text-charcoal/50">{fmtAt(l.at)} · {l.byName}</span> — {l.text}</li>)}</ul>
          </details>
        )}
      </div>
    </Modal>
  );
}
