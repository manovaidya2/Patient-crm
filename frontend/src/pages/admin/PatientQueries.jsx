import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MessageCircleQuestion, RefreshCw, Search } from 'lucide-react';
import api from '../../api/axios.js';
import useLiveEvent from '../../api/useLiveEvent.js';
import { PageHeader } from '../../components/ui/Layout.jsx';
import QueryCard from '../../components/advice/QueryCard.jsx';
import { openQfOf, qfDueAt } from '../../components/advice/adviceParts.jsx';

// "Patient Queries" (PCC): every query the PCC raised with the doctor, by where it stands - waiting for the doctor
// (ring the alarm), answer ready (send it to the patient), sent (mark it solved, or make a Query Follow-up when the
// patient needs a call), follow-up (its Query Follow-up is still to do), solved. The admin / manager see everyone's.
// [key, label, number colour, what to do there]
const TABS = [
  ['with_doctor', 'Waiting for doctor', 'text-[#7C5B2E]', 'The doctor has not answered yet. Ring the doctor if it is taking long.'],
  ['to_send', 'Send to patient', 'text-[#C2410C]', 'The doctor has answered. Give the answer to the patient and mark it sent.'],
  ['sent', 'Sent to patient', 'text-[#9A5B0B]', 'The answer is with the patient. Mark the query solved, or make a Query follow-up if the patient needs a call.'],
  ['follow_up', 'Follow-up', 'text-[#4C2F8F]', 'A Query follow-up is still to do. Open it to make the call; then the query can be marked solved.'],
  ['solved', 'Solved', 'text-[#1F6B41]', ''],
];
// "Q-123", "q123", "000123" -> "Q-000123" (a Query ID); '' when the search is not one.
const parseRef = (text) => { const m = String(text || '').trim().match(/^q?-?\s*0*(\d{1,7})$/i); return m && Number(m[1]) > 0 ? `Q-${String(Number(m[1])).padStart(6, '0')}` : ''; };
// Most urgent first: the Query follow-up due soonest (late ones on top), then emergencies, then the oldest.
const dueOf = (r) => qfDueAt(openQfOf(r))?.getTime() ?? Infinity;
const order = (a, b) => (dueOf(a) - dueOf(b)) || (Number(b.isUrgent) - Number(a.isUrgent)) || (new Date(a.askedAt) - new Date(b.askedAt));

export default function PatientQueries() {
  const [params, setParams] = useSearchParams();
  const focusId = params.get('q') || '';
  const [tab, setTab] = useState('');
  const [open, setOpen] = useState(null);
  const [solved, setSolved] = useState(null);
  // How many are solved: it comes with the open list, so the tab shows its number before the solved list is opened.
  const [solvedCount, setSolvedCount] = useState(null);
  const keepCount = (data) => { if (Number.isFinite(data?.solvedCount)) setSolvedCount(data.solvedCount); };
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/advice/queries', { params: { view: 'open' }, skipCache: true });
      setOpen(data.rows || []); keepCount(data); setError('');
    } catch (err) { setError(err.response?.data?.message || 'Queries could not be loaded'); } finally { setLoading(false); }
  }, []);
  const loadSolved = useCallback(async () => {
    try { const { data } = await api.get('/advice/queries', { params: { view: 'solved' }, skipCache: true }); setSolved(data.rows || []); keepCount(data); } catch { setSolved([]); }
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);
  useEffect(() => { if (tab === 'solved' && solved === null) loadSolved(); }, [tab, solved, loadSolved]);
  useLiveEvent('advice:changed', () => { load(); if (solved !== null) loadSolved(); });

  const byTab = useMemo(() => {
    const groups = { with_doctor: [], to_send: [], sent: [], follow_up: [], solved: solved || [] };
    (open || []).forEach((r) => groups[r.progress]?.push(r));
    Object.keys(groups).filter((k) => k !== 'solved').forEach((k) => groups[k].sort(order));
    return groups;
  }, [open, solved]);

  // Opened from My Day (?q=<id>): its tab, highlighted and scrolled to.
  useEffect(() => {
    if (!open) return;
    if (focusId) {
      const row = open.find((r) => r.id === focusId);
      if (row) { setTab(row.progress); setTimeout(() => document.getElementById(`query-${focusId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 150); return; }
    }
    if (!tab) setTab(byTab.to_send.length ? 'to_send' : byTab.sent.length ? 'sent' : byTab.follow_up.length ? 'follow_up' : 'with_doctor');
  }, [open, focusId]); // eslint-disable-line react-hooks/exhaustive-deps

  const needle = search.trim().toLowerCase();
  const rows = (byTab[tab] || []).filter((r) => !needle || [r.ref, r.patientName, r.patientCode, r.query, r.advice, r.requestedByName].some((v) => String(v || '').toLowerCase().includes(needle)));
  // A Query ID typed in the search: that query, whatever its tab or status (looked up on the server when not loaded).
  const refAsked = parseRef(search);
  const [byRef, setByRef] = useState({ ref: '', row: null, loading: false, error: '' });
  useEffect(() => {
    if (!refAsked) return undefined;
    const here = [...(open || []), ...(solved || [])].find((r) => r.ref === refAsked);
    if (here) { setByRef({ ref: refAsked, row: here, loading: false, error: '' }); return undefined; }
    let live = true;
    setByRef({ ref: refAsked, row: null, loading: true, error: '' });
    const t = setTimeout(() => {
      api.get('/advice/queries', { params: { ref: refAsked }, skipCache: true })
        .then(({ data }) => { if (live) setByRef({ ref: refAsked, row: data.rows?.[0] || null, loading: false, error: '' }); })
        .catch((err) => { if (live) setByRef({ ref: refAsked, row: null, loading: false, error: err.response?.data?.message || 'Could not look up the Query ID' }); });
    }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [refAsked, open, solved]);
  const refRow = refAsked && byRef.ref === refAsked ? byRef : null;
  const lateCount = byTab.follow_up.filter((r) => dueOf(r) < Date.now()).length;
  const tabHint = TABS.find(([key]) => key === tab)?.[3] || '';
  const replace = (advice) => {
    if (!advice) { load(); return; }
    if (advice.progress === 'solved') { setOpen((list) => (list || []).filter((r) => r.id !== advice.id)); setSolved((list) => (list ? [advice, ...list.filter((r) => r.id !== advice.id)] : list)); if ((open || []).some((r) => r.id === advice.id)) setSolvedCount((n) => (n === null ? n : n + 1)); }
    else setOpen((list) => (list || []).map((r) => (r.id === advice.id ? advice : r)));
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Patient Queries" icon={MessageCircleQuestion} subtitle="Queries raised with the doctor: ring the doctor if there is no answer, send the answer to the patient, then mark it solved. Make a Query follow-up only when the patient needs a call. Every step keeps its time." />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {TABS.map(([key, label, color]) => (
          <button key={key} type="button" aria-pressed={tab === key} onClick={() => { setTab(key); if (focusId) setParams({}, { replace: true }); }} className={`rounded-[12px] border px-3 py-2.5 text-left ${tab === key ? 'border-sage bg-[#F3F6F2] ring-1 ring-sage' : 'border-[#E8DFCB] bg-white hover:border-sage/50'}`}>
            <p className="text-[10.5px] font-bold uppercase tracking-wide text-charcoal/55">{label}</p>
            <p className={`font-display text-[20px] font-extrabold ${color}`}>{key === 'solved' ? (solvedCount ?? (solved ? solved.length : '-')) : byTab[key].length}</p>
            {key === 'follow_up' && lateCount > 0 && <p className="text-[11px] font-bold text-[#B42318]">{lateCount} late</p>}
          </button>
        ))}
      </div>
      {tabHint && <p className="text-[13px] text-charcoal/65">{tabHint}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[220px] flex-1 sm:max-w-sm"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-charcoal/40" /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Query ID (Q-000123), patient or query" className="w-full rounded-lg border border-cardline bg-white py-2 pl-8 pr-3 text-sm outline-none focus:border-sage" /></label>
        <p className="text-xs text-charcoal/55">Raise a new query from Follow Ups or the patient's page (Sessions & Advice).</p>
        <button type="button" onClick={() => { load(); if (solved !== null) loadSolved(); }} aria-label="Refresh" className="ml-auto rounded-lg p-2 text-sage hover:bg-[#F3F6F2]"><RefreshCw size={15} className={loading ? 'animate-spin' : ''} /></button>
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {refRow && (
        <section className="space-y-2 rounded-xl border border-[#1F5F4A]/30 bg-[#F6FAF7] p-3" aria-label="Query ID search">
          <p className="text-xs font-bold uppercase tracking-wide text-[#1F4F3D]">Query ID {refAsked}</p>
          {refRow.loading ? <p className="text-sm text-charcoal/55">Looking it up...</p>
            : refRow.error ? <p role="alert" className="text-sm text-red-700">{refRow.error}</p>
              : refRow.row ? <QueryCard row={refRow.row} canAct={refRow.row.canAct ?? true} highlight onChanged={(advice) => { replace(advice); if (advice) setByRef((b) => ({ ...b, row: advice })); }} />
                : <p className="text-sm text-charcoal/60">No query has this ID.</p>}
        </section>
      )}
      {open === null ? <p className="rounded-xl border border-cardline bg-white py-10 text-center text-sm text-charcoal/55">Loading queries...</p>
        : !rows.length ? (refRow ? null : <p className="rounded-xl border border-dashed border-cardline bg-white py-10 text-center text-sm text-charcoal/55">{needle ? 'No query matches the search.' : tab === 'solved' && solved === null ? 'Loading...' : 'Nothing here.'}</p>)
          : <div className="space-y-3">{rows.map((r) => <QueryCard key={r.id} row={r} canAct={r.canAct ?? true} highlight={r.id === focusId} onChanged={replace} />)}</div>}
    </div>
  );
}
