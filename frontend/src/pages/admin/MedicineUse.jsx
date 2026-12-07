import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, ClipboardCheck, Clock3, ExternalLink, History, Search, ShieldCheck } from 'lucide-react';
import api from '../../api/axios.js';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Drawer from '../../components/ui/Drawer.jsx';
import { Chip, poInput } from '../../components/purchaseOrders/CreatePurchaseOrderModal.jsx';
import { PageHeader, Section, StatRow, StatTile } from '../../components/ui/Layout.jsx';

// India days as 'YYYY-MM-DD' (the sheet is kept by India days).
const todayIst = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const asDate = (day) => new Date(`${day}T00:00:00+05:30`);
const fmt = (day, options) => asDate(day).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', ...options });
const dayLabel = (day) => fmt(day, { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
const timeOf = (iso) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
const dateTime = (iso) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const num = (v) => (v == null || Number.isNaN(Number(v)) ? '-' : Number.isInteger(Number(v)) ? String(v) : String(Math.round(Number(v) * 1000) / 1000));
const rangeLabel = (sheet) => (sheet.period === 'day' ? dayLabel(sheet.day)
  : sheet.period === 'week' ? `${fmt(sheet.from, { day: '2-digit', month: 'short' })} - ${fmt(sheet.to, { day: '2-digit', month: 'short', year: 'numeric' })}`
    : fmt(sheet.from, { month: 'long', year: 'numeric' }));
const PERIODS = [['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly']];
const KINDS = [['medicine', 'Medicines'], ['component', 'Components'], ['packing', 'Packing']];
const ROLE_NAME = { medicine_department: 'Medicine Department', doctor: 'Doctor', admin: 'Admin', manager: 'Manager' };
const ErrorText = ({ children }) => (children ? <p role="alert" className="rounded-lg bg-[#8C3B2E]/8 px-3 py-2 text-sm text-[#8C3B2E]">{children}</p> : null);

// How a day stands: nothing used, waiting for the Medicine Department, waiting for the doctor, or checked by both.
const DAY_TONE = {
  empty: 'border-[#E8DFCB] bg-white text-charcoal/45',
  pending: 'border-[#FDBA74] bg-[#FFF7ED] text-[#9A3412]',
  verified: 'border-sky-200 bg-sky-50 text-sky-900',
  reverified: 'border-emerald-200 bg-emerald-50 text-emerald-800',
};
const DAY_TEXT = { empty: 'No use', pending: 'To verify', verified: 'To re-verify', reverified: 'Checked' };

// One of the two checks of a day: who did it and when, or the button to do it now.
function CheckStep({ number, title, stamp, changed, waitText, canAct, actLabel, busy, onAct }) {
  const [note, setNote] = useState('');
  const done = Boolean(stamp) && !changed;
  return (
    <div className={`min-w-0 rounded-xl border p-3 ${done ? 'border-emerald-200 bg-emerald-50/60' : canAct ? 'border-[#FDBA74] bg-[#FFF7ED]' : 'border-[#E8DFCB] bg-white'}`}>
      <p className="flex items-center gap-2 text-sm font-bold text-charcoal">
        <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${done ? 'bg-emerald-600 text-white' : 'bg-[#EFE3CF] text-charcoal/70'}`}>{done ? <CheckCircle2 size={14} /> : number}</span>{title}
      </p>
      {stamp && <p className="mt-1.5 text-sm text-charcoal/80">{done ? 'Done' : 'Was done'} by <b>{stamp.byName}</b>{ROLE_NAME[stamp.byRole] ? ` (${ROLE_NAME[stamp.byRole]})` : ''} · {dateTime(stamp.at)}{stamp.note ? <span className="block text-charcoal/65">Note: {stamp.note}</span> : null}</p>}
      {changed > 0 && <p className="mt-1.5 flex items-start gap-1.5 text-xs font-semibold text-[#9A3412]"><AlertTriangle size={13} className="mt-0.5 shrink-0" />Stock changed after this check: it has to be done again.</p>}
      {canAct ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <input className={`${poInput} min-w-0 flex-1`} aria-label={`${title} note`} placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} disabled={busy} />
          <Button size="sm" disabled={busy} onClick={() => onAct(note).then(() => setNote(''))}><ShieldCheck size={14} />{busy ? 'Saving...' : actLabel}</Button>
        </div>
      ) : !done && <p className="mt-1.5 text-xs text-charcoal/55">{waitText}</p>}
    </div>
  );
}

export default function MedicineUse() {
  const [period, setPeriod] = useState('day');
  const [date, setDate] = useState(todayIst);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [kind, setKind] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState('');
  // The item whose history is open in the side panel.
  const [historyOf, setHistoryOf] = useState(null);
  const [history, setHistory] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { const { data: d } = await api.get('/medicine-use', { params: { period, date }, skipCache: true }); setData(d); setError(''); }
    catch (err) { setError(err.response?.data?.message || 'Could not load the sheet'); }
    finally { setLoading(false); }
  }, [period, date]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!notice) return undefined; const t = setTimeout(() => setNotice(''), 6000); return () => clearTimeout(t); }, [notice]);
  useEffect(() => {
    if (!historyOf) return;
    setHistory(null);
    api.get('/medicine-use/history', { params: { item: historyOf.itemId, period, date }, skipCache: true }).then(({ data: d }) => setHistory(d.rows)).catch(() => setHistory([]));
  }, [historyOf, period, date]);

  const sheet = data?.sheet || null;
  const today = sheet?.today || todayIst();
  const check = async (action, note) => {
    setBusy(action); setError('');
    try { const { data: d } = await api.post(`/medicine-use/${sheet.day}/${action}`, { note }); setNotice(d.message); await load(); }
    catch (err) { setError(err.response?.data?.message || 'Could not save the check'); }
    finally { setBusy(''); }
  };
  const openDay = (day) => { setPeriod('day'); setDate(day); };

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (sheet?.rows || []).filter((r) => (!kind || r.kind === kind) && (!q || [r.code, r.name].some((v) => String(v || '').toLowerCase().includes(q))));
  }, [sheet, kind, query]);
  const countOf = (k) => (sheet?.rows || []).filter((r) => r.kind === k).length;
  const dayState = sheet?.period === 'day' ? sheet.days[0] : null;
  const usedDays = (sheet?.days || []).filter((d) => d.status !== 'empty');
  const title = sheet ? rangeLabel(sheet) : '';

  return (
    <div className="space-y-4">
      <PageHeader icon={ClipboardCheck} title="Daily Medicine Use" subtitle="What went out of Stocks for the medicines made each day. The sheet fills itself from the stock ledger; the Medicine Department verifies each day and the doctor re-verifies it." />

      <section className="flex flex-wrap items-center gap-2.5 rounded-[14px] border border-[#E8DFCB] bg-white px-3.5 py-3">
        <div className="flex flex-wrap gap-1.5">{PERIODS.map(([key, label]) => <Chip key={key} active={period === key} onClick={() => setPeriod(key)}>{label}</Chip>)}</div>
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="outline" aria-label="Previous" disabled={!sheet} onClick={() => setDate(sheet.previous)}><ChevronLeft size={15} /></Button>
          <input type="date" aria-label="Date" className={`${poInput} w-[160px]`} value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} />
          <Button size="sm" variant="outline" aria-label="Next" disabled={!sheet || sheet.next > today} onClick={() => setDate(sheet.next)}><ChevronRight size={15} /></Button>
          <Button size="sm" variant="outline" disabled={date === today && period === 'day'} onClick={() => openDay(today)}>Today</Button>
        </div>
        <p className="ml-auto font-display text-[15px] font-extrabold text-charcoal">{title}{loading && <span className="ml-2 text-xs font-normal text-charcoal/50">Loading...</span>}</p>
      </section>

      <ErrorText>{error}</ErrorText>
      {notice && <p role="status" className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800"><CheckCircle2 size={15} />{notice}</p>}

      {sheet && (
        <>
          <StatRow min={170}>
            <StatTile label="Patients' medicine prepared" value={sheet.totals.patients} hint={sheet.period === 'day' ? 'on this day' : `in this ${sheet.period}`} />
            <StatTile label="Medicines used" value={sheet.totals.medicines} />
            <StatTile label="Components used" value={sheet.totals.components} />
            <StatTile label="Stock entries" value={sheet.totals.entries} hint="drawn or returned" />
          </StatRow>

          {dayState ? (
            <Section title={`Check of ${dayLabel(dayState.day)}`} icon={ShieldCheck} action={<Badge tone={dayState.status === 'reverified' ? 'green' : dayState.status === 'verified' ? 'teal' : dayState.status === 'pending' ? 'orange' : 'inactive'}>{DAY_TEXT[dayState.status]}</Badge>}>
              <div className="grid gap-3 md:grid-cols-2">
                <CheckStep number={1} title="Medicine Department verifies" stamp={dayState.verified} changed={dayState.changedAfterVerify}
                  canAct={data.canVerify && !dayState.future && ['pending', 'empty'].includes(dayState.status)} actLabel={dayState.verified ? 'Verify again' : 'Verify this day'} busy={busy === 'verify'} onAct={(note) => check('verify', note)}
                  waitText={dayState.future ? 'This day has not come yet.' : 'Waiting for the Medicine Department to verify the use of this day.'} />
                <CheckStep number={2} title="Doctor re-verifies" stamp={dayState.reverified} changed={dayState.changedAfterReverify}
                  canAct={data.canReverify && dayState.status === 'verified'} actLabel={dayState.reverified ? 'Re-verify again' : 'Re-verify this day'} busy={busy === 'reverify'} onAct={(note) => check('reverify', note)}
                  waitText={dayState.status === 'verified' ? 'Waiting for the doctor to re-verify.' : 'Opens once the Medicine Department has verified this day.'} />
              </div>
            </Section>
          ) : (
            <Section title="Daily checks" icon={ShieldCheck} action={<span className="text-xs text-charcoal/60">{usedDays.filter((d) => d.status === 'reverified').length} of {usedDays.length} day{usedDays.length === 1 ? '' : 's'} with use checked by both</span>}>
              <div className="grid gap-1.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))' }}>
                {sheet.days.map((d) => (
                  <button key={d.day} type="button" disabled={d.future} onClick={() => openDay(d.day)} title={`${dayLabel(d.day)}: ${d.future ? 'not yet' : DAY_TEXT[d.status]}${d.entries ? `, ${d.entries} stock entries` : ''}`}
                    className={`rounded-lg border px-2 py-1.5 text-left transition disabled:cursor-default disabled:opacity-50 ${DAY_TONE[d.status]} ${d.future ? '' : 'hover:brightness-95'}`}>
                    <span className="block text-[11px] font-semibold">{fmt(d.day, { weekday: 'short' })} {fmt(d.day, { day: '2-digit', month: 'short' })}</span>
                    <span className="block text-[11px]">{d.future ? '-' : DAY_TEXT[d.status]}</span>
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-charcoal/55">Open a day to see its sheet and to verify it.</p>
            </Section>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1.5"><Chip active={!kind} onClick={() => setKind('')}>All ({sheet.rows.length})</Chip>{KINDS.map(([key, label]) => <Chip key={key} active={kind === key} onClick={() => setKind(key)}>{label} ({countOf(key)})</Chip>)}</div>
            <div className="relative ml-auto min-w-0 flex-1 sm:max-w-xs"><Search size={16} className="absolute left-3 top-2.5 text-charcoal/45" /><input className={`${poInput} !pl-9`} placeholder="Code or name" aria-label="Search by code or name" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
          </div>

          <div className="overflow-x-auto rounded-[14px] border border-[#E8DFCB] bg-white">
            <table className="w-full text-sm">
              <thead className="bg-[#FBF7ED] text-[10.5px] font-bold uppercase tracking-wide text-charcoal/60"><tr><th className="px-3 py-2 text-left">Item</th><th className="px-3 py-2 text-right">Used</th><th className="px-3 py-2 text-right">Returned</th><th className="px-3 py-2 text-right">Net used</th><th className="px-3 py-2 text-right">Patients</th><th className="px-3 py-2 text-right">In stock now</th><th className="px-3 py-2" /></tr></thead>
              <tbody>
                {!rows.length ? <tr><td colSpan={7} className="p-8 text-center text-charcoal/55">{sheet.rows.length ? 'Nothing matches the filter.' : sheet.period === 'day' ? 'No medicine was prepared and nothing was drawn from stock on this day.' : `Nothing was drawn from stock in this ${sheet.period}.`}</td></tr>
                  : KINDS.filter(([key]) => rows.some((r) => r.kind === key)).map(([key, label]) => [
                    <tr key={`head-${key}`} className="border-t border-[#E8DFCB] bg-[#FBF7ED]/60"><td colSpan={7} className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wide text-sage">{label}</td></tr>,
                    ...rows.filter((r) => r.kind === key).map((r) => (
                      <tr key={r.itemId} className="border-t border-[#F0E8D8]">
                        <td className="px-3 py-2"><b className="text-charcoal">{r.name}</b><span className="block font-mono text-[11px] text-charcoal/55">{r.code}</span>{r.withMedicines.length > 0 && <span className="block text-[11px] text-charcoal/60">with {r.withMedicines.join(', ')}</span>}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right font-mono">{num(r.used)} {r.unit}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-charcoal/60">{r.returned ? `${num(r.returned)} ${r.unit}` : '-'}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right font-mono font-bold text-charcoal">{num(r.net)} {r.unit}</td>
                        <td className="px-3 py-2 text-right font-mono">{r.patients}{r.otherEntries > 0 && <span className="block font-sans text-[11px] text-charcoal/55">+ {r.otherEntries} from Stocks page</span>}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-charcoal/70">{r.inStock == null ? '-' : `${num(r.inStock)} ${r.unit}`}</td>
                        <td className="px-3 py-2 text-right"><Button size="sm" variant="outline" aria-haspopup="dialog" onClick={() => setHistoryOf(r)}><History size={13} />Check history</Button></td>
                      </tr>
                    )),
                  ])}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-charcoal/55">Used: drawn at the preparation of a medicine job, or reduced on the Stocks page. Returned: a preparation that was reverted, or a return entry. "In stock now" is the stock at this moment, not at the end of that day.</p>
        </>
      )}

      <Drawer slide open={Boolean(historyOf)} onClose={() => setHistoryOf(null)} title={historyOf ? `History · ${historyOf.name}` : ''} widthClass="max-w-md">
        {historyOf && (
          <>
            <p className="font-mono text-xs text-charcoal/60">{historyOf.code} · {title}</p>
            <div className="mt-2 grid grid-cols-3 gap-2 text-center">
              {[['Used', historyOf.used], ['Returned', historyOf.returned], ['Net used', historyOf.net]].map(([label, value]) => <div key={label} className="rounded-lg border border-cardline bg-white px-2 py-1.5"><span className="block text-[10.5px] font-bold uppercase tracking-wide text-charcoal/55">{label}</span><b className="font-mono text-sm text-charcoal">{num(value)} {historyOf.unit}</b></div>)}
            </div>
            {history === null ? <p className="py-6 text-center text-sm text-charcoal/55">Loading...</p> : !history.length ? <p className="py-6 text-center text-sm text-charcoal/55">No entries in this period.</p> : (
              <ol className="mt-4 space-y-2.5">
                {history.map((h, index) => (
                  <li key={h.id} className="rounded-lg border border-cardline bg-white p-2.5 text-sm">
                    {sheet?.period !== 'day' && (index === 0 || history[index - 1].day !== h.day) && <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-sage">{dayLabel(h.day)}</p>}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        {h.jobId ? <Link to={`/admin/medicine-jobs/${h.jobId}`} className="inline-flex items-center gap-1 font-bold text-charcoal hover:text-sage hover:underline">{h.patientName || 'Patient'}<ExternalLink size={12} /></Link> : <b className="text-charcoal">Entry on the Stocks page</b>}
                        <p className="text-xs text-charcoal/60">{h.jobId ? [h.patientCode, h.poNumber && `PO ${h.poNumber}`, h.phase != null && `Phase ${h.phase}`].filter(Boolean).join(' · ') : h.note || h.ref || 'No reason written'}</p>
                      </div>
                      <b className={`shrink-0 whitespace-nowrap font-mono ${h.type === 'return' ? 'text-emerald-700' : 'text-[#8C3B2E]'}`}>{h.type === 'return' ? '+' : '−'}{num(h.quantity)} {historyOf.unit}</b>
                    </div>
                    {h.via && <p className="mt-1 text-xs font-semibold text-sage">with {h.via}</p>}
                    <p className="mt-1 flex items-center gap-1 text-[11px] text-charcoal/55"><Clock3 size={11} />{timeOf(h.at)} · {h.type === 'return' ? 'returned' : 'used'}{h.byName ? ` · ${h.byName}` : ''}{h.jobId && h.note ? ` · ${h.note}` : ''}</p>
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </Drawer>
    </div>
  );
}
