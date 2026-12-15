import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageSquarePlus, Pencil, Plus, Target, Trash2, TrendingUp } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { formatDay, formatMoney, roleFamilyName, todayDay } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import JourneyBar from '../../components/JourneyBar.jsx';
import PersonSelect from '../../components/PersonSelect.jsx';
import usePeople from '../../usePeople.js';
import { DataTable, Empty, Field, Loading, Notice, PageHeader, Panel, Tabs, inputClass } from '../../components/HrUi.jsx';
import DeleteRecord from '../../components/DeleteRecord.jsx';
import { Rating, ScorePill, TONE_BADGE, useAction, useLoad, useTab } from './joiningUi.jsx';
import LinesEditor from './LinesEditor.jsx';

const TABS = ['scores', 'kpis', 'feedback', 'pip', 'increments'];
const personLink = (id) => `${HR_PAGES.employees}/${id}`;
const thisMonth = () => todayDay().slice(0, 7);
const pct = (v) => (v === null || v === undefined ? <span className="text-charcoal/40">No data</span> : `${v}%`);
const FEEDBACK_TONE = { Praise: 'green', Coaching: 'teal', Improve: 'amber', Warning: 'danger' };
const PIP_TONE = { Active: 'amber', Extended: 'orange', Passed: 'green', Failed: 'danger' };

function Dialog({ open, title, onClose, busy, error, onSubmit, submitLabel, children, wide }) {
  return (
    <Modal open={open} onClose={() => !busy && onClose()} title={title} className={wide ? 'max-w-2xl' : 'max-w-md'}>
      {open && (
        <form onSubmit={onSubmit} className="space-y-4">
          {children}
          {error && <Notice tone="error">{error}</Notice>}
          <div className="flex justify-end gap-2 border-t border-cardline pt-4">
            <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Saving...' : submitLabel}</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

// ---------- Scores ----------

function ScoresTab({ personParam }) {
  const [month, setMonth] = useState(thisMonth());
  const { data, error } = useLoad(`/hr/joining/performance/scores?month=${month}`);
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <p className="flex-1 text-[13px] text-charcoal/65">{data ? `Score = KPI attainment (${data.weights.wKpi}%) + attendance and punctuality (${data.weights.wAttendance}%) + feedback (${data.weights.wFeedback}%). Where something has no data it is left out, never counted as zero.` : ''}</p>
        <label className="flex items-center gap-2 text-sm font-semibold text-charcoal">Month<input type="month" className={`${inputClass} w-40`} value={month} max={thisMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
      </div>
      {error ? <Notice tone="error">{error}</Notice> : !data ? <Loading /> : (
        <DataTable rows={personParam ? [...data.rows].sort((a, b) => (b.id === personParam) - (a.id === personParam)) : data.rows} empty="No one is working yet." columns={[
          { key: 'name', label: 'Employee', render: (r) => <><Link to={personLink(r.id)} className={`font-semibold hover:text-teal-800 ${r.id === personParam ? 'text-teal-800' : ''}`}>{r.name}</Link><span className="block text-xs text-charcoal/55">{r.designation || r.roleFamilyName}</span></> },
          { key: 'score', label: 'Score', render: (r) => <ScorePill value={r.score.overall} /> },
          { key: 'kpi', label: 'KPIs', align: 'right', render: (r) => pct(r.score.kpi) },
          { key: 'att', label: 'Attendance', align: 'right', render: (r) => pct(r.score.att) },
          { key: 'fb', label: 'Feedback', align: 'right', render: (r) => pct(r.score.fb) },
          { key: 'change', label: 'vs last month', align: 'right', render: (r) => (r.change === null ? '' : <span className={r.change > 0 ? 'text-[#1F6B41]' : r.change < 0 ? 'text-[#9F1D1D]' : ''}>{r.change > 0 ? '+' : ''}{r.change}</span>) },
          { key: 'growth', label: 'Growth view', render: (r) => <><Badge tone={TONE_BADGE[r.growth.tone] || 'default'}>{r.growth.label}</Badge><span className="block text-xs text-charcoal/55">{r.growth.reason}</span></> },
        ]} />
      )}
    </div>
  );
}

// ---------- KPIs and log ----------

function KpisTab({ personParam, setNotice }) {
  const { data, error, reload } = useLoad('/hr/joining/performance/kpis');
  const { people } = usePeople();
  const [log, setLog] = useState(null);
  const [editing, setEditing] = useState(false);
  const action = useAction();
  useEffect(() => { if (personParam && data && !log) openLog(); }, [personParam, data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading />;
  function openLog() { action.setError(''); setLog({ personId: personParam || '', kpiKey: '', date: todayDay(), value: '', note: '' }); }
  const person = people.find((p) => p.id === log?.personId);
  const kpisFor = person ? data.kpis.filter((k) => k.family === person.roleFamily) : [];
  const submit = async (e) => { e.preventDefault(); if (await action.run(() => api.post('/hr/joining/performance/kpi-entries', log))) { setLog(null); setNotice('KPI value logged.'); reload(); } };
  const remove = async (entry) => { if (window.confirm(`Remove ${entry.kpiName} = ${entry.value} for ${entry.person}?`) && await action.run(() => api.delete(`/hr/joining/performance/kpi-entries/${entry.id}`))) { setNotice('Entry removed.'); reload(); } };
  const families = [...new Set(data.kpis.map((k) => k.family))];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button onClick={openLog}><Plus size={14} />Log a KPI value</Button>
        {data.can.editLibrary && <Button variant="outline" onClick={() => { action.setError(''); setEditing(true); }}><Pencil size={14} />Edit KPI library</Button>}
      </div>
      {action.error && !log && !editing && <Notice tone="error">{action.error}</Notice>}
      <Panel title="Recent KPI entries">
        <DataTable rows={data.entries} empty="No KPI value logged yet." columns={[
          { key: 'date', label: 'Date', render: (e) => formatDay(e.date) },
          { key: 'person', label: 'Person' },
          { key: 'kpiName', label: 'KPI' },
          { key: 'value', label: 'Value', align: 'right' },
          { key: 'byName', label: 'Logged by' },
          ...(data.can.deleteEntry ? [{ key: 'x', label: '', render: (e) => <button type="button" title="Remove" aria-label="Remove this entry" onClick={() => remove(e)} className="rounded p-1 text-charcoal/45 hover:bg-[#FBECE9] hover:text-[#8C3B2E]"><Trash2 size={14} /></button> }] : []),
        ]} />
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        {families.map((family) => (
          <Panel key={family} title={roleFamilyName(family)}>
            <ul className="divide-y divide-[#F0E8D8] text-[13px]">
              {data.kpis.filter((k) => k.family === family).map((k) => (
                <li key={k.key} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="min-w-0 flex-1">{k.name}</span>
                  <span className="text-charcoal/60">{k.better === 'lower' ? 'at most' : 'target'} {k.target} {k.unit} {k.kind === 'sum' ? `per ${{ d: 'day', w: 'week', m: 'month' }[k.per]}` : '(average)'}</span>
                  {Number(k.weight) !== 1 && <Badge tone="default">weight {k.weight}</Badge>}
                </li>
              ))}
            </ul>
          </Panel>
        ))}
      </div>
      <Dialog open={Boolean(log)} title="Log a KPI value" onClose={() => setLog(null)} busy={action.busy} error={action.error} onSubmit={submit} submitLabel="Log value">
        {log && <>
          <Field label="Employee" required><PersonSelect required value={log.personId} onChange={(id) => setLog({ ...log, personId: id, kpiKey: '' })} /></Field>
          <Field label="KPI" required hint={person && !kpisFor.length ? `No KPI is set for ${roleFamilyName(person.roleFamily)} yet.` : undefined}>
            <select className={inputClass} required value={log.kpiKey} onChange={(e) => setLog({ ...log, kpiKey: e.target.value })}>
              <option value="">{person ? 'Choose a KPI' : 'Choose the employee first'}</option>
              {kpisFor.map((k) => <option key={k.key} value={k.key}>{k.name} ({k.unit})</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date" required><input className={inputClass} type="date" required max={todayDay()} value={log.date} onChange={(e) => setLog({ ...log, date: e.target.value })} /></Field>
            <Field label="Value" required><input className={inputClass} type="number" step="any" min={0} required value={log.value} onChange={(e) => setLog({ ...log, value: e.target.value })} /></Field>
          </div>
          <Field label="Note"><input className={inputClass} maxLength={300} value={log.note} onChange={(e) => setLog({ ...log, note: e.target.value })} /></Field>
        </>}
      </Dialog>
      <LinesEditor open={editing} title="KPI library" hint="Per role family: target, unit, average or total per day / week / month, and whether higher or lower is better." rows={data.kpis}
        columns={[
          { key: 'family', label: 'Role family', type: 'select', options: data.families.map((f) => [f.key, f.name]), width: 'w-44' },
          { key: 'name', label: 'KPI' },
          { key: 'target', label: 'Target', type: 'number', width: 'w-20' },
          { key: 'unit', label: 'Unit', width: 'w-20' },
          { key: 'kind', label: 'Kind', type: 'select', options: [['avg', 'Average'], ['sum', 'Total']], width: 'w-28' },
          { key: 'per', label: 'Per', type: 'select', options: [['d', 'Day'], ['w', 'Week'], ['m', 'Month']], width: 'w-24' },
          { key: 'better', label: 'Better when', type: 'select', options: [['higher', 'Higher'], ['lower', 'Lower']], width: 'w-24' },
          { key: 'weight', label: 'Weight', type: 'number', width: 'w-20' },
        ]}
        blank={{ family: 'counsellor', name: '', target: 0, unit: '', kind: 'avg', per: 'd', better: 'higher', weight: 1 }}
        busy={action.busy} error={action.error} onClose={() => setEditing(false)}
        onSave={async (rows) => { if (await action.run(() => api.put('/hr/joining/library/kpis', { list: rows }))) { setEditing(false); setNotice('KPI library saved.'); reload(); } }} />
    </div>
  );
}

// ---------- Feedback ----------

function FeedbackTab({ personParam, setNotice }) {
  const { data, error, reload } = useLoad('/hr/joining/performance/feedback');
  const [form, setForm] = useState(null);
  const action = useAction();
  useEffect(() => { if (personParam && data && !form) open(); }, [personParam, data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading />;
  function open() { action.setError(''); setForm({ personId: personParam || '', date: todayDay(), fromName: '', type: 'Coaching', rating: '', keepDoing: '', improve: '', action: '' }); }
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const submit = async (e) => { e.preventDefault(); if (await action.run(() => api.post('/hr/joining/performance/feedback', form))) { setForm(null); setNotice('Feedback saved.'); reload(); } };
  return (
    <div className="space-y-4">
      <Button onClick={open}><MessageSquarePlus size={14} />Give feedback</Button>
      <DataTable rows={data.feedback} empty="No feedback yet." columns={[
        { key: 'date', label: 'Date', render: (f) => formatDay(f.date) },
        { key: 'to', label: 'To', render: (f) => (f.toId ? <Link to={personLink(f.toId)} className="font-semibold hover:text-teal-800">{f.to}</Link> : f.to) },
        { key: 'fromName', label: 'From' },
        { key: 'type', label: 'Type', render: (f) => <Badge tone={FEEDBACK_TONE[f.type]}>{f.type}</Badge> },
        { key: 'rating', label: 'Rating', align: 'right', render: (f) => (f.rating ? `${f.rating}/5` : '') },
        { key: 'keepDoing', label: 'Keep doing' },
        { key: 'improve', label: 'Improve' },
        { key: 'action', label: 'Agreed action' },
        { key: 'del', label: '', render: (f) => <DeleteRecord kind="feedback" id={f.id} name={`Feedback to ${f.to}`} label="" onDeleted={(message) => { setNotice(message); reload(); }} /> },
      ]} />
      <Dialog open={Boolean(form)} title="Give feedback" onClose={() => setForm(null)} busy={action.busy} error={action.error} onSubmit={submit} submitLabel="Save feedback" wide>
        {form && <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="To" required><PersonSelect required value={form.personId} onChange={(id) => setForm({ ...form, personId: id })} /></Field>
            <Field label="Date" required><input className={inputClass} type="date" required max={todayDay()} value={form.date} onChange={set('date')} /></Field>
            <Field label="From" hint="Empty = you."><input className={inputClass} maxLength={100} value={form.fromName} onChange={set('fromName')} /></Field>
            <Field label="Type"><select className={inputClass} value={form.type} onChange={set('type')}>{data.types.map((t) => <option key={t}>{t}</option>)}</select></Field>
          </div>
          <Field label="Rating"><Rating label="Rating" value={form.rating} onChange={(v) => setForm({ ...form, rating: v ?? '' })} /></Field>
          <Field label="Keep doing"><textarea className={`${inputClass} min-h-[56px]`} maxLength={1000} value={form.keepDoing} onChange={set('keepDoing')} /></Field>
          <Field label="Improve"><textarea className={`${inputClass} min-h-[56px]`} maxLength={1000} value={form.improve} onChange={set('improve')} /></Field>
          <Field label="Agreed action"><textarea className={`${inputClass} min-h-[56px]`} maxLength={1000} value={form.action} onChange={set('action')} /></Field>
        </>}
      </Dialog>
    </div>
  );
}

// ---------- PIP ----------

function PipTab({ setNotice }) {
  const { data, error, reload } = useLoad('/hr/joining/performance/pips');
  const [dialog, setDialog] = useState(null); // { kind: start | checkin | update, pip?, ... }
  const action = useAction();
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading />;
  const open = (kind, pip, extra) => { action.setError(''); setDialog({ kind, pip, ...extra }); };
  const set = (key) => (e) => setDialog({ ...dialog, [key]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    const { kind, pip } = dialog;
    const request = kind === 'start' ? () => api.post('/hr/joining/performance/pips', { personId: dialog.personId, start: dialog.start, days: dialog.days, reason: dialog.reason, goals: dialog.goals, supervisor: dialog.supervisor })
      : kind === 'checkin' ? () => api.post(`/hr/joining/performance/pips/${pip.id}/checkins`, { date: dialog.date, progress: dialog.progress, rating: dialog.rating, next: dialog.next })
        : () => api.patch(`/hr/joining/performance/pips/${pip.id}`, { status: dialog.status, outcome: dialog.outcome, days: dialog.days });
    const done = await action.run(request);
    if (done) { setDialog(null); setNotice(done.message || 'Saved.'); reload(); }
  };
  const openPips = data.pips.filter((p) => p.open);
  const closed = data.pips.filter((p) => !p.open);
  return (
    <div className="space-y-4">
      <Notice>A PIP is fair and specific: measurable goals, weekly check-ins, a fixed end date. The outcome is Pass, Extend or Exit. Default length is {data.pipDays} days.</Notice>
      <Button onClick={() => open('start', null, { personId: '', start: todayDay(), days: data.pipDays, reason: '', goals: '', supervisor: '' })}><Plus size={14} />Start a PIP</Button>
      {!openPips.length && <Empty>No PIP in progress.</Empty>}
      <div className="grid gap-4 lg:grid-cols-2">
        {openPips.map((pip) => (
          <Panel key={pip.id} title={pip.person.name} hint={`${formatDay(pip.start)} to ${formatDay(pip.ends)} · ${pip.daysLeft >= 0 ? `${pip.daysLeft} days left` : `ended ${-pip.daysLeft} days ago`}${pip.supervisor ? ` · supervisor ${pip.supervisor}` : ''}`}
            action={<span className="flex items-center gap-1.5"><Badge tone={PIP_TONE[pip.status]}>{pip.status}</Badge><DeleteRecord kind="pip" id={pip.id} name={`PIP of ${pip.person.name}`} label="" onDeleted={(message) => { setNotice(message); reload(); }} /></span>}>
            <p className="text-[13px] text-charcoal/75">{pip.reason}</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-[13px] text-charcoal">{pip.goals.map((g) => <li key={g}>{g}</li>)}</ol>
            {pip.checkinDue && <div className="mt-3"><Notice tone="warn">A weekly check-in is due{pip.lastCheckin ? ` (last on ${formatDay(pip.lastCheckin)})` : ''}.</Notice></div>}
            {pip.checkins.length > 0 && (
              <ul className="mt-3 space-y-2 border-t border-[#F0E8D8] pt-3">
                {pip.checkins.map((c) => <li key={c.id} className="text-[13px]"><span className="font-semibold">{formatDay(c.date)}{c.rating ? ` · ${c.rating}/5` : ''}</span> {c.progress}{c.next && <span className="block text-xs text-charcoal/55">Next: {c.next}</span>}</li>)}
              </ul>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => open('checkin', pip, { date: todayDay(), progress: '', rating: '', next: '' })}>Add check-in</Button>
              <Button size="sm" variant="outline" onClick={() => open('update', pip, { status: 'Passed', outcome: '', days: pip.days })}>Close or extend</Button>
            </div>
          </Panel>
        ))}
      </div>
      {closed.length > 0 && (
        <Panel title="Closed PIPs">
          <DataTable rows={closed} columns={[
            { key: 'name', label: 'Employee', render: (p) => p.person.name },
            { key: 'start', label: 'Period', render: (p) => `${formatDay(p.start)} to ${formatDay(p.ends)}` },
            { key: 'status', label: 'Result', render: (p) => <Badge tone={PIP_TONE[p.status]}>{p.status}</Badge> },
            { key: 'outcome', label: 'Outcome and decision' },
            { key: 'del', label: '', render: (p) => <DeleteRecord kind="pip" id={p.id} name={`PIP of ${p.person.name}`} label="" onDeleted={(message) => { setNotice(message); reload(); }} /> },
          ]} />
        </Panel>
      )}
      <Dialog open={Boolean(dialog)} wide={dialog?.kind === 'start'} onClose={() => setDialog(null)} busy={action.busy} error={action.error} onSubmit={submit}
        title={dialog?.kind === 'start' ? 'Start a PIP' : dialog?.kind === 'checkin' ? `PIP check-in: ${dialog.pip.person.name}` : `Close or extend: ${dialog?.pip?.person.name || ''}`}
        submitLabel={dialog?.kind === 'start' ? 'Start PIP' : dialog?.kind === 'checkin' ? 'Save check-in' : 'Save'}>
        {dialog?.kind === 'start' && <>
          <Field label="Employee" required><PersonSelect required value={dialog.personId} onChange={(id) => setDialog({ ...dialog, personId: id })} /></Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Start" required><input className={inputClass} type="date" required value={dialog.start} onChange={set('start')} /></Field>
            <Field label="Days" required><input className={inputClass} type="number" min={7} max={180} required value={dialog.days} onChange={set('days')} /></Field>
            <Field label="Supervisor"><input className={inputClass} maxLength={100} value={dialog.supervisor} onChange={set('supervisor')} /></Field>
          </div>
          <Field label="Reason and gaps" required><textarea className={`${inputClass} min-h-[64px]`} required maxLength={1000} value={dialog.reason} onChange={set('reason')} /></Field>
          <Field label="Measurable goals" required hint="One per line."><textarea className={`${inputClass} min-h-[88px]`} required value={dialog.goals} onChange={set('goals')} /></Field>
        </>}
        {dialog?.kind === 'checkin' && <>
          <Field label="Date" required><input className={inputClass} type="date" required max={todayDay()} value={dialog.date} onChange={set('date')} /></Field>
          <Field label="Progress against the goals" required><textarea className={`${inputClass} min-h-[72px]`} required maxLength={1000} value={dialog.progress} onChange={set('progress')} /></Field>
          <Field label="Rating"><Rating label="Rating" value={dialog.rating} onChange={(v) => setDialog({ ...dialog, rating: v ?? '' })} /></Field>
          <Field label="Next steps"><input className={inputClass} maxLength={500} value={dialog.next} onChange={set('next')} /></Field>
        </>}
        {dialog?.kind === 'update' && <>
          <Field label="Result"><select className={inputClass} value={dialog.status} onChange={set('status')}>{['Passed', 'Failed', 'Extended'].map((s) => <option key={s}>{s}</option>)}</select></Field>
          {dialog.status === 'Extended' && <Field label="Total length (days)" required><input className={inputClass} type="number" min={7} max={365} required value={dialog.days} onChange={set('days')} /></Field>}
          <Field label="Outcome and decision" required={dialog.status !== 'Extended'}><textarea className={`${inputClass} min-h-[72px]`} required={dialog.status !== 'Extended'} maxLength={1000} value={dialog.outcome} onChange={set('outcome')} /></Field>
          {dialog.status === 'Failed' && <Notice tone="warn">Failing a PIP does not end the job by itself. Open the exit in Exit Management if that is the decision.</Notice>}
        </>}
      </Dialog>
    </div>
  );
}

// ---------- Increments and growth ----------

function IncrementsTab({ setNotice }) {
  const { data, error, reload } = useLoad('/hr/joining/performance/increments');
  const [dialog, setDialog] = useState(null); // { kind: propose | approve | reject, ... }
  const action = useAction();
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading />;
  const open = (kind, extra) => { action.setError(''); setDialog({ kind, ...extra }); };
  const set = (key) => (e) => setDialog({ ...dialog, [key]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    const request = dialog.kind === 'propose'
      ? () => api.post('/hr/joining/performance/increments', { personId: dialog.row.id, toCtc: dialog.toCtc, effectiveFrom: dialog.effectiveFrom, reason: dialog.reason })
      : () => api.post(`/hr/joining/performance/increments/${dialog.row.pending.id}/${dialog.kind}`, { note: dialog.note });
    const done = await action.run(request);
    if (done) { setDialog(null); setNotice(done.message); reload(); }
  };
  const [m0, m1, m2] = data.months;
  return (
    <div className="space-y-4">
      <Notice>Cycle {data.incrementMonths} months, minimum {data.minTenureMonths} months of service. This is evidence for the decision, not an automatic raise: HR proposes, the HR Admin or the Super Admin approves, and the salary changes on approval.</Notice>
      <DataTable rows={data.rows} empty="No one is working yet." columns={[
        { key: 'name', label: 'Employee', render: (r) => <><Link to={personLink(r.id)} className="font-semibold hover:text-teal-800">{r.name}</Link><span className="block text-xs text-charcoal/55">{r.designation || r.roleFamilyName}</span></> },
        { key: 'ctc', label: 'Monthly CTC', align: 'right', render: (r) => (r.ctc ? formatMoney(r.ctc) : <span className="text-charcoal/40">Not set</span>) },
        { key: 'tenure', label: 'Tenure', align: 'right', render: (r) => (r.tenureMonths === null ? '' : `${r.tenureMonths} mo`) },
        { key: 'last', label: 'Last change', render: (r) => (r.lastChange ? `${formatDay(r.lastChange)}${r.lastChangeIsIncrement ? '' : ' (joined)'}` : '') },
        { key: 'scores', label: `Scores ${m2.slice(5)} · ${m1.slice(5)} · ${m0.slice(5)}`, render: (r) => [...r.monthScores].reverse().map((s) => (s === null ? '-' : s)).join(' · ') },
        { key: 'rec', label: 'Recommendation', render: (r) => <><Badge tone={TONE_BADGE[r.recommendation.tone] || 'default'}>{r.recommendation.label}</Badge><span className="block text-xs text-charcoal/55">{r.recommendation.reason}</span></> },
        { key: 'act', label: '', render: (r) => (r.pending ? (
          <div className="flex flex-wrap justify-end gap-1.5">
            <span className="text-xs font-semibold text-[#C2410C]">Proposed {formatMoney(r.pending.toCtc)}</span>
            {data.can.decide && <><Button size="sm" onClick={() => open('approve', { row: r, note: '' })}>Approve</Button><Button size="sm" variant="outline" onClick={() => open('reject', { row: r, note: '' })}>Reject</Button></>}
          </div>
        ) : <Button size="sm" variant="outline" onClick={() => open('propose', { row: r, toCtc: r.ctc || '', effectiveFrom: todayDay(), reason: r.recommendation.reason || '' })}><TrendingUp size={13} />Propose</Button>) },
      ]} />
      {data.history.length > 0 && (
        <Panel title="Salary changes">
          <DataTable rows={data.history} columns={[
            { key: 'person', label: 'Employee' },
            { key: 'change', label: 'Change', render: (i) => `${formatMoney(i.fromCtc)} → ${formatMoney(i.toCtc)}` },
            { key: 'effectiveFrom', label: 'From', render: (i) => formatDay(i.effectiveFrom) },
            { key: 'status', label: 'Status', render: (i) => <Badge tone={i.status === 'Approved' ? 'green' : i.status === 'Rejected' ? 'danger' : 'amber'}>{i.status}</Badge> },
            { key: 'by', label: 'By', render: (i) => [i.proposedByName, i.decidedByName].filter(Boolean).join(' → ') },
            { key: 'reason', label: 'Reason', render: (i) => [i.reason, i.decisionNote].filter(Boolean).join(' · ') },
            { key: 'del', label: '', render: (i) => <DeleteRecord kind="increment" id={i.id} name={`Salary change of ${i.person}`} label="" onDeleted={(message) => { setNotice(message); reload(); }} /> },
          ]} />
        </Panel>
      )}
      <Dialog open={Boolean(dialog)} onClose={() => setDialog(null)} busy={action.busy} error={action.error} onSubmit={submit}
        title={dialog ? `${{ propose: 'Propose a salary change', approve: 'Approve the salary change', reject: 'Reject the salary change' }[dialog.kind]}: ${dialog.row.name}` : ''}
        submitLabel={dialog?.kind === 'propose' ? 'Propose' : dialog?.kind === 'approve' ? 'Approve' : 'Reject'}>
        {dialog?.kind === 'propose' && <>
          <p className="text-sm text-charcoal/70">Now {dialog.row.ctc ? formatMoney(dialog.row.ctc) : 'no salary set'} a month.</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="New monthly CTC (₹)" required><input className={inputClass} type="number" min={1} required value={dialog.toCtc} onChange={set('toCtc')} /></Field>
            <Field label="From" required><input className={inputClass} type="date" required value={dialog.effectiveFrom} onChange={set('effectiveFrom')} /></Field>
          </div>
          <Field label="Why" required><textarea className={`${inputClass} min-h-[64px]`} required maxLength={1000} value={dialog.reason} onChange={set('reason')} /></Field>
        </>}
        {dialog && dialog.kind !== 'propose' && <>
          <p className="text-sm text-charcoal/75">{formatMoney(dialog.row.ctc)} → {formatMoney(dialog.row.pending.toCtc)} from {formatDay(dialog.row.pending.effectiveFrom)}.{dialog.kind === 'approve' ? ' The salary on the profile changes now (each part keeps its share).' : ''}</p>
          <Field label={dialog.kind === 'reject' ? 'Why not' : 'Note'} required={dialog.kind === 'reject'}><input className={inputClass} required={dialog.kind === 'reject'} maxLength={500} value={dialog.note} onChange={set('note')} /></Field>
        </>}
      </Dialog>
    </div>
  );
}

// Performance & Growth: scores, KPIs, feedback, PIPs, and increments.
export default function Performance() {
  const [tab, setTab, params] = useTab(TABS, 'scores');
  const [notice, setNotice] = useState('');
  const personParam = params.get('person') || '';
  return (
    <div className="space-y-5">
      <JourneyBar kind="people" current="performance" />
      <PageHeader title="Performance & Growth" icon={Target}>Monthly scores from KPIs, attendance and feedback, the PIPs, and the evidence for increments.</PageHeader>
      {notice && <Notice tone="good">{notice}</Notice>}
      <Tabs value={tab} onChange={(key) => { setNotice(''); setTab(key); }} tabs={[
        { key: 'scores', label: 'Scores' },
        { key: 'kpis', label: 'KPIs and log' },
        { key: 'feedback', label: 'Feedback' },
        { key: 'pip', label: 'PIP' },
        { key: 'increments', label: 'Increments and growth' },
      ]} />
      {tab === 'scores' && <ScoresTab personParam={personParam} />}
      {tab === 'kpis' && <KpisTab personParam={personParam} setNotice={setNotice} />}
      {tab === 'feedback' && <FeedbackTab personParam={personParam} setNotice={setNotice} />}
      {tab === 'pip' && <PipTab setNotice={setNotice} />}
      {tab === 'increments' && <IncrementsTab setNotice={setNotice} />}
    </div>
  );
}
