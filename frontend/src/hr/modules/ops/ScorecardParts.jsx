import { useState } from 'react';
import { History, Plus } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { formatDay, todayDay } from '../../constants.js';
import { errorText } from '../../useHr.js';
import { DataTable, Empty, Field, Loading, Notice, Panel, inputClass } from '../../components/HrUi.jsx';
import { BandPill, ScorePill, useLoad } from './opsUi.jsx';

const PER = { d: 'day', w: 'week', m: 'month' };
const fmt = (v, unit) => (v === null || v === undefined ? 'No data' : `${Math.round(v * 10) / 10}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`);

// One KRA with its KPIs; manual KPIs can be logged here.
export function KraCard({ kra, member, onLogged }) {
  const [log, setLog] = useState(null);
  const [history, setHistory] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try { await api.post(`/hr/ops/scorecard/kpis/${log.kpi.id}/entries`, { user: member.id, day: log.day, value: log.value, note: log.note }); setLog(null); onLogged(); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  const openHistory = async (kpi) => {
    setHistory({ kpi, entries: null });
    try { const { data } = await api.get(`/hr/ops/scorecard/kpis/${kpi.id}/entries`, { params: { user: member.id }, skipCache: true }); setHistory({ kpi, entries: data.entries }); } catch (err) { setHistory({ kpi, entries: [], error: errorText(err) }); }
  };
  const remove = async (entry) => {
    if (!window.confirm('Leave this value out of the score? It stays on record.')) return;
    try { await api.post(`/hr/ops/scorecard/entries/${entry.id}/remove`); await openHistory(history.kpi); onLogged(); } catch (err) { setHistory({ ...history, error: errorText(err) }); }
  };
  return (
    <Panel title={kra.name} hint={`Weight ${kra.weight}%`} action={<ScorePill score={kra.score} />}>
      <DataTable rows={kra.kpis} columns={[
        { key: 'name', label: 'KPI', render: (k) => <><span className="font-semibold">{k.name}</span><span className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px] text-charcoal/55"><Badge tone={k.manual ? 'amber' : 'teal'}>{k.manual ? 'Manual' : 'Auto'}</Badge>{!k.manual && k.sourceName}{!k.connected && ' (not connected)'}</span></> },
        { key: 'target', label: 'Target', render: (k) => `${k.dir === 'down' ? '≤ ' : ''}${fmt(k.target, k.unit)}` },
        { key: 'value', label: 'Actual', render: (k) => <span className={k.value === null ? 'text-charcoal/40' : ''}>{fmt(k.value, k.unit)}</span> },
        { key: 'progress', label: 'Progress', render: (k) => <span className="block h-1.5 w-20 overflow-hidden rounded-full bg-[#EFE8D8]"><span className="block h-full rounded-full bg-teal-600" style={{ width: `${k.score ?? 0}%` }} /></span> },
        { key: 'score', label: 'Score', render: (k) => <ScorePill score={k.score} /> },
        { key: 'act', label: '', render: (k) => k.manual && (
          <span className="flex gap-1">
            <Button size="sm" variant="outline" onClick={() => { setError(''); setLog({ kpi: k, day: todayDay(), value: '', note: '' }); }}><Plus size={12} />Log</Button>
            <button type="button" className="rounded-md p-1.5 text-charcoal/50 hover:bg-offwhite-200" aria-label="History" title="History" onClick={() => openHistory(k)}><History size={14} /></button>
          </span>
        ) },
      ]} />
      <Modal open={Boolean(log)} onClose={() => !busy && setLog(null)} title={`Log a value: ${log?.kpi.name || ''}`}>
        {log && (
          <form onSubmit={save} className="space-y-4">
            <p className="text-sm text-charcoal/70">For {member.name}. Target {fmt(log.kpi.targetRaw, log.kpi.unit)} per {PER[log.kpi.per]}.</p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Date"><input className={inputClass} type="date" max={todayDay()} value={log.day} onChange={(event) => setLog({ ...log, day: event.target.value })} /></Field>
              <Field label="Value" required><input className={inputClass} type="number" step="any" required value={log.value} onChange={(event) => setLog({ ...log, value: event.target.value })} autoFocus /></Field>
            </div>
            <Field label="Note"><input className={inputClass} maxLength={300} value={log.note} onChange={(event) => setLog({ ...log, note: event.target.value })} /></Field>
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4"><Button variant="outline" onClick={() => setLog(null)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save value'}</Button></div>
          </form>
        )}
      </Modal>
      <Modal open={Boolean(history)} onClose={() => setHistory(null)} title={`History: ${history?.kpi.name || ''}`}>
        {history && (!history.entries ? <Loading /> : (
          <div className="space-y-3">
            {history.error && <Notice tone="error">{history.error}</Notice>}
            {!history.entries.length && <Empty>No values logged.</Empty>}
            <ul className="divide-y divide-[#F0E8D8]">{history.entries.map((e) => (
              <li key={e.id} className="flex items-center gap-3 py-2 text-[13px]">
                <span className="min-w-0 flex-1"><span className="font-semibold">{formatDay(e.day)}: {e.value}</span>{e.note && <span className="block text-charcoal/60">{e.note}</span>}<span className="block text-xs text-charcoal/45">by {e.byName}</span></span>
                <button type="button" className="text-xs font-semibold text-charcoal/50 hover:text-[#8C3B2E]" onClick={() => remove(e)}>Leave out</button>
              </li>
            ))}</ul>
          </div>
        ))}
      </Modal>
    </Panel>
  );
}

// The last 30 working days of checklist completion, one bar a day, against the 90% goal.
export function ChecklistChart({ chart }) {
  const days = chart.filter((d) => d.percent !== null);
  if (days.length < 2) return <Empty>Not enough working days with a checklist yet.</Empty>;
  return (
    <div>
      <div className="relative flex h-32 items-end gap-[3px]" role="img" aria-label={`Daily checklist completion over the last ${days.length} working days`}>
        <span className="pointer-events-none absolute inset-x-0 border-t border-dashed border-[#2F7D55]/60" style={{ bottom: '90%' }} aria-hidden="true" />
        {days.map((d) => (
          <span key={d.day} title={`${formatDay(d.day, { day: 'numeric', month: 'short' })}: ${d.percent}%`} className={`min-w-[4px] flex-1 rounded-t ${d.percent >= 90 ? 'bg-[#2F7D55]' : d.percent >= 65 ? 'bg-[#D9A441]' : 'bg-[#C2410C]'}`} style={{ height: `${Math.max(d.percent, 2)}%` }} />
        ))}
      </div>
      <p className="mt-2 flex justify-between text-[11px] text-charcoal/50"><span>{formatDay(days[0].day, { day: 'numeric', month: 'short' })}</span><span>Goal 90%</span><span>{formatDay(days[days.length - 1].day, { day: 'numeric', month: 'short' })}</span></p>
    </div>
  );
}

// Team overview: everyone in the HR team for the period.
export function TeamTab({ period, onOpen }) {
  const { data, error } = useLoad('/hr/ops/scorecard/team', { period });
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading />;
  return (
    <Panel title={`HR team, ${data.range.label.toLowerCase()}`}>
      <DataTable rows={data.rows} empty="No one in the HR team yet." onRowClick={(r) => onOpen(r.id)} columns={[
        { key: 'name', label: 'Person', render: (r) => <><span className="font-semibold">{r.name}</span><span className="block text-xs text-charcoal/55">{r.levelName}</span></> },
        { key: 'overall', label: 'Overall', render: (r) => <span className="flex items-center gap-2"><ScorePill score={r.overall} suffix="" /><BandPill score={r.overall} /></span> },
        { key: 'checklist', label: 'Checklist', render: (r) => <ScorePill score={r.checklist} /> },
        { key: 'kpi', label: 'KPIs', render: (r) => <ScorePill score={r.kpi} /> },
        { key: 'data', label: 'Data', render: (r) => `${r.withData}/${r.totalKpis}` },
        { key: 'delta', label: 'vs previous', render: (r) => (r.delta === null ? '—' : <span className={r.delta >= 0 ? 'text-[#1F6B41]' : 'text-[#9F1D1D]'}>{r.delta >= 0 ? '+' : ''}{r.delta}</span>) },
        { key: 'review', label: 'Review', render: (r) => <span className={r.review.due ? 'font-semibold text-[#C2410C]' : 'text-charcoal/60'}>{r.review.text}</span> },
      ]} />
    </Panel>
  );
}

// Reviews of one person, and recording a new one (the scores of this month are kept with it).
export function ReviewsTab({ member }) {
  const { data, error, reload } = useLoad('/hr/ops/scorecard/reviews', { user: member.id });
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading />;
  const save = async (event) => {
    event.preventDefault(); setBusy(true); setFormError('');
    try { await api.post('/hr/ops/scorecard/reviews', { ...form, user: member.id }); setForm(null); reload(); } catch (err) { setFormError(errorText(err)); } finally { setBusy(false); }
  };
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Panel title={`Reviews of ${member.name}`} action={<Button size="sm" onClick={() => { setFormError(''); setForm({ type: 'monthly', date: todayDay(), rating: '3', decision: 'Continue', wentWell: '', gaps: '', notes: '', nextDate: '' }); }}><Plus size={13} />Record a review</Button>}>
        {!data.reviews.length && <Empty>No review yet.</Empty>}
        <ul className="space-y-3">
          {data.reviews.map((r) => (
            <li key={r.id} className="rounded-xl border border-[#F0E8D8] p-3 text-[13px]">
              <p className="flex flex-wrap items-center gap-2 font-semibold text-charcoal">{formatDay(r.date)} · {r.typeName} · rating {r.rating}/5<ScorePill score={r.snapshot.overall} suffix="" /><Badge tone="purple">{r.decision}</Badge></p>
              {r.wentWell && <p className="mt-1.5 text-charcoal/80"><span className="font-semibold">Went well: </span>{r.wentWell}</p>}
              {r.gaps && <p className="mt-1 text-charcoal/80"><span className="font-semibold">Gaps: </span>{r.gaps}</p>}
              {r.notes && <p className="mt-1 text-charcoal/70">{r.notes}</p>}
              <p className="mt-1.5 text-xs text-charcoal/50">Checklist {r.snapshot.checklist ?? '—'}% · KPIs {r.snapshot.kpi ?? '—'}% · next review {formatDay(r.nextDate)} · by {r.byName}</p>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="Review rhythm" hint={data.due.text}>
        <ul className="space-y-2 text-[13px]">
          {Object.entries(data.types).map(([key, t]) => <li key={key}><span className="font-semibold text-charcoal">{t.name}</span><span className="block text-charcoal/60">Every {t.every} days</span></li>)}
        </ul>
      </Panel>
      <Modal open={Boolean(form)} onClose={() => !busy && setForm(null)} title={`Review: ${member.name}`} className="max-w-xl">
        {form && (
          <form onSubmit={save} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Type"><select className={inputClass} value={form.type} onChange={set('type')}>{Object.entries(data.types).map(([k, t]) => <option key={k} value={k}>{t.name}</option>)}</select></Field>
              <Field label="Date"><input className={inputClass} type="date" value={form.date} onChange={set('date')} /></Field>
              <Field label="Rating (1 to 5)"><select className={inputClass} value={form.rating} onChange={set('rating')}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}</select></Field>
              <Field label="Decision"><select className={inputClass} value={form.decision} onChange={set('decision')}>{data.decisions.map((d) => <option key={d}>{d}</option>)}</select></Field>
            </div>
            <Field label="What went well"><textarea className={`${inputClass} min-h-[64px]`} value={form.wentWell} onChange={set('wentWell')} /></Field>
            <Field label="Gaps and what to fix"><textarea className={`${inputClass} min-h-[64px]`} value={form.gaps} onChange={set('gaps')} /></Field>
            <Field label="Notes"><textarea className={`${inputClass} min-h-[48px]`} value={form.notes} onChange={set('notes')} /></Field>
            <Field label="Next review date" hint="Empty = by the rhythm of this type."><input className={inputClass} type="date" value={form.nextDate} onChange={set('nextDate')} /></Field>
            {formError && <Notice tone="error">{formError}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4"><Button variant="outline" onClick={() => setForm(null)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save review'}</Button></div>
          </form>
        )}
      </Modal>
    </div>
  );
}

// Appraisal: the last three months as evidence for a conversation, not an automatic decision.
export function AppraisalTab({ member }) {
  const { data, error } = useLoad('/hr/ops/scorecard/appraisal', { user: member.id });
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading />;
  return (
    <div className="space-y-5">
      <Notice>Evidence for a conversation about growth or an increment, not an automatic decision.</Notice>
      <div className="grid gap-3 md:grid-cols-3">
        {data.months.map((m) => (
          <div key={m.month} className="rounded-[14px] border border-[#E8DFCB] bg-white p-4 shadow-card">
            <p className="text-xs font-semibold text-charcoal/55">{formatDay(`${m.month}-01`, { month: 'long', year: 'numeric' })}</p>
            <p className="mt-1 flex items-center gap-2 font-display text-2xl font-extrabold text-charcoal">{m.overall ?? '—'}<BandPill score={m.overall} /></p>
            <p className="mt-1 text-xs text-charcoal/60">Checklist {m.checklist ?? '—'}% · KPIs {m.kpi ?? '—'}% · {m.withData}/{m.totalKpis} KPIs with data</p>
          </div>
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Suggested stance" hint={data.average === null ? 'No scored month yet.' : `Average of the scored months: ${data.average}`}>
          <p className="text-[15px] font-semibold text-charcoal">{data.stance}</p>
          <p className="mt-2 text-[13px] text-charcoal/65">Average review rating, last 90 days: {data.reviewRating ?? 'no review'}</p>
        </Panel>
        <Panel title="KPIs">
          <p className="text-[13px] font-semibold text-[#1F6B41]">Consistently strong (85+ every month)</p>
          <p className="text-[13px] text-charcoal/70">{data.strong.join(', ') || 'None yet'}</p>
          <p className="mt-3 text-[13px] font-semibold text-[#9F1D1D]">To improve (under 65 in a month)</p>
          <p className="text-[13px] text-charcoal/70">{data.toImprove.join(', ') || 'None'}</p>
        </Panel>
      </div>
    </div>
  );
}
