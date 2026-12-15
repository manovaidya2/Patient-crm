import { useMemo, useState } from 'react';
import { Lock, MessageSquareWarning, Plus } from 'lucide-react';
import api from '../../../api/axios.js';
import { useHrLive } from '../../useHrLive.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { formatDay, formatStamp, todayDay } from '../../constants.js';
import PersonSelect from '../../components/PersonSelect.jsx';
import usePeople from '../../usePeople.js';
import { DataTable, Field, Loading, Notice, PageHeader, Panel, TodayTile, inputClass } from '../../components/HrUi.jsx';
import DeleteRecord from '../../components/DeleteRecord.jsx';
import { useLoad, useSaver } from './policyUi.js';

const SEVERITY_TONE = { Low: 'default', Medium: 'amber', High: 'orange', Critical: 'danger' };
const STATUS_TONE = { Open: 'orange', Investigating: 'amber', Escalated: 'danger', Resolved: 'green', Closed: 'inactive' };
const addDaysTo = (day, n) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + Number(n || 0)); return d.toISOString().slice(0, 10); };

function RaiseForm({ data, onClose, onSaved }) {
  const { departments } = usePeople();
  const [form, setForm] = useState({ date: todayDay(), type: 'Staff grievance', severity: 'Medium', department: '', anonymous: false, raisedById: '', againstId: '', what: '', assignedToName: '', resolveBy: '', restricted: false });
  const { busy, error, run } = useSaver();
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const due = form.resolveBy || addDaysTo(form.date, data.lists.slaDays[form.severity] ?? 3);
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(() => api.post('/hr/policy/grievances', { ...form, raisedById: form.anonymous ? '' : form.raisedById }), onSaved); }}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Date"><input className={inputClass} type="date" max={todayDay()} value={form.date} onChange={set('date')} /></Field>
        <Field label="Type"><select className={inputClass} value={form.type} onChange={set('type')}>{data.lists.types.map((x) => <option key={x}>{x}</option>)}</select></Field>
        <Field label="Severity"><select className={inputClass} value={form.severity} onChange={set('severity')}>{data.lists.severities.map((x) => <option key={x}>{x}</option>)}</select></Field>
      </div>
      {form.type === 'Harassment' && <Notice tone="warn">Harassment cases are restricted to the HR Admin and the Super Admin, and go to the Internal Committee as the law requires.</Notice>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Raised by" hint="Leave empty, or tick anonymous, to keep the name out.">
          <PersonSelect value={form.anonymous ? '' : form.raisedById} onChange={(id) => setForm({ ...form, raisedById: id, anonymous: !id })} placeholder="Anonymous" />
        </Field>
        <Field label="About (optional)"><PersonSelect value={form.againstId} onChange={(id) => setForm({ ...form, againstId: id })} placeholder="Nobody named" /></Field>
        <Field label="Department"><select className={inputClass} value={form.department} onChange={set('department')}><option value="">Not set</option>{departments.map((d) => <option key={d}>{d}</option>)}</select></Field>
        <Field label="Assigned to"><input className={inputClass} maxLength={100} value={form.assignedToName} onChange={set('assignedToName')} placeholder="Who looks into it" /></Field>
      </div>
      <Field label="What happened" required hint="Keep it factual. It stays confidential."><textarea className={`${inputClass} min-h-[110px]`} required minLength={5} maxLength={4000} value={form.what} onChange={set('what')} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Resolve by" hint={form.resolveBy ? undefined : `From the severity: ${formatDay(due)}`}><input className={inputClass} type="date" min={form.date} value={form.resolveBy} onChange={set('resolveBy')} /></Field>
        {data.seesRestricted && form.type !== 'Harassment' && (
          <label className="mt-6 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-teal-700" checked={form.restricted} onChange={(e) => setForm({ ...form, restricted: e.target.checked })} /><span>Restricted: only the HR Admin and the Super Admin see it</span></label>
        )}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex justify-end gap-2 border-t border-cardline pt-4"><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Raise case'}</Button></div>
    </form>
  );
}

function CaseDialog({ item, data, onClose, onSaved }) {
  const [form, setForm] = useState({ status: item.status, assignedToName: item.assignedToName, resolveBy: item.resolveBy, resolution: item.resolution, note: '' });
  const { busy, error, run } = useSaver();
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5"><Badge tone={SEVERITY_TONE[item.severity]}>{item.severity}</Badge><Badge tone="default">{item.type}</Badge>{item.restricted && <Badge tone="purple"><Lock size={11} />Restricted</Badge>}{item.pastSla && <Badge tone="danger">Past the resolve-by date</Badge>}</div>
      <p className="text-xs text-charcoal/55">{formatDay(item.date)} · raised by {item.raisedByName || 'Anonymous'}{item.againstName ? ` · about ${item.againstName}` : ''}{item.department ? ` · ${item.department}` : ''}</p>
      <p className="whitespace-pre-line rounded-lg bg-offwhite-100 p-3 text-sm text-charcoal">{item.what}</p>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => api.patch(`/hr/policy/grievances/${item.id}`, { ...form, ...(item.acknowledged ? {} : { acknowledge: true }) }), onSaved); }}>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Status"><select className={inputClass} value={form.status} onChange={set('status')}>{data.lists.statuses.map((x) => <option key={x}>{x}</option>)}</select></Field>
          <Field label="Assigned to"><input className={inputClass} maxLength={100} value={form.assignedToName} onChange={set('assignedToName')} /></Field>
          <Field label="Resolve by"><input className={inputClass} type="date" value={form.resolveBy} onChange={set('resolveBy')} /></Field>
        </div>
        <Field label="Resolution" hint="Needed to resolve or close the case."><textarea className={`${inputClass} min-h-[80px]`} maxLength={4000} value={form.resolution} onChange={set('resolution')} /></Field>
        <Field label="Add a note to the history"><input className={inputClass} maxLength={500} value={form.note} onChange={set('note')} placeholder="e.g. Heard both sides separately" /></Field>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose} disabled={busy}>Close</Button><Button type="submit" disabled={busy}>{busy ? 'Saving...' : item.acknowledged ? 'Save' : 'Acknowledge and save'}</Button></div>
      </form>
      {item.timeline.length > 0 && (
        <div className="border-t border-cardline pt-3">
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-charcoal/50">History</p>
          <ol className="space-y-2">{item.timeline.map((t, i) => <li key={i} className="text-[13px]"><span className="block">{t.text}</span><span className="text-xs text-charcoal/50">{t.byName} · {formatStamp(t.at)}</span></li>)}</ol>
        </div>
      )}
    </div>
  );
}

// Grievances: confidential cases, acknowledged within 24 hours and closed within the SLA.
export default function Grievances() {
  const { data, error, loading, reload } = useLoad('/hr/policy/grievances');
  useHrLive(() => { reload(); }, ['grievances', 'policy']); // live: a new case shows without a page refresh
  const [raising, setRaising] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [filter, setFilter] = useState('open');
  const rows = useMemo(() => (data?.cases || []).filter((g) => (filter === 'open' ? !['Resolved', 'Closed'].includes(g.status) : filter === 'closed' ? ['Resolved', 'Closed'].includes(g.status) : true)), [data, filter]);
  if (error) return <Notice tone="error">{error}</Notice>;
  if (loading) return <Loading>Loading cases...</Loading>;
  const k = data.kpis;
  const open = data.cases.find((g) => g.id === openId);
  return (
    <div className="space-y-5">
      <PageHeader title="Grievances" icon={MessageSquareWarning} actions={<Button onClick={() => setRaising(true)}><Plus size={14} />Raise a case</Button>}>
        Staff concerns, conflicts and complaints, handled fairly and in confidence.
      </PageHeader>
      <Notice tone="warn"><b>Confidential.</b> {data.seesRestricted ? 'You can see every case, including restricted ones.' : 'You see every case except restricted ones (harassment), which only the HR Admin and the Super Admin see.'} Cases are acknowledged within 24 hours and closed within the SLA: critical same day, high 1 day, medium 3 days, low 7 days.</Notice>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <TodayTile label="Open" value={k.open} sub="Cases" tone={k.open ? 'warn' : 'good'} onClick={() => setFilter('open')} />
        <TodayTile label="Past SLA" value={k.pastSla} sub={k.pastSla ? 'Escalate' : 'On time'} tone={k.pastSla ? 'bad' : ''} onClick={() => setFilter('open')} />
        <TodayTile label="Resolved (90 days)" value={k.resolved90} sub="Closed cases" onClick={() => setFilter('closed')} />
        <TodayTile label="Anonymous suggestions" value={k.suggestions} sub="Ideas from the team" onClick={() => setFilter('all')} />
      </div>
      <div className="flex gap-1.5">{[['open', 'Open'], ['closed', 'Resolved and closed'], ['all', 'All']].map(([key, label]) => <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${filter === key ? 'border-teal-700 bg-teal-700 text-white' : 'border-cardline bg-white text-charcoal/75'}`}>{label}</button>)}</div>
      <DataTable rows={rows} onRowClick={(g) => setOpenId(g.id)} empty={filter === 'open' ? 'No open cases.' : 'No cases here.'}
        columns={[
          { key: 'date', label: 'Date', render: (g) => formatDay(g.date) },
          { key: 'type', label: 'Type', render: (g) => <span className="inline-flex items-center gap-1">{g.restricted && <Lock size={12} aria-label="Restricted" />}{g.type}</span> },
          { key: 'severity', label: 'Severity', render: (g) => <Badge tone={SEVERITY_TONE[g.severity]}>{g.severity}</Badge> },
          { key: 'department', label: 'Department' },
          { key: 'raisedByName', label: 'Raised by' },
          { key: 'what', label: 'What happened', render: (g) => <span className="line-clamp-2 max-w-xs text-xs text-charcoal/75">{g.what}</span> },
          { key: 'assignedToName', label: 'Assigned to' },
          { key: 'resolveBy', label: 'Resolve by', render: (g) => <span className={g.pastSla ? 'font-bold text-[#C2410C]' : ''}>{formatDay(g.resolveBy)}</span> },
          { key: 'status', label: 'Status', render: (g) => <Badge tone={STATUS_TONE[g.status]}>{g.status}</Badge> },
          { key: 'del', label: '', render: (g) => <DeleteRecord kind="grievance" id={g.id} name={`${g.type} case`} label="" onDeleted={reload} /> },
        ]} />
      <Panel title="How cases are handled">
        <ol className="list-decimal space-y-1 pl-5 text-[13px] text-charcoal">
          <li>Anyone can raise a case, with or without their name.</li>
          <li>HR acknowledges within 24 hours and assigns an owner.</li>
          <li>Hear all sides separately; record facts, not opinions.</li>
          <li>Decide the action; inform the people involved.</li>
          <li>Follow up after a week to confirm it is resolved.</li>
          <li>Harassment complaints go to the Internal Committee as the law requires.</li>
        </ol>
      </Panel>
      <Modal open={raising} onClose={() => setRaising(false)} title="Raise a case" className="max-w-2xl">
        {raising && <RaiseForm data={data} onClose={() => setRaising(false)} onSaved={() => { setRaising(false); reload(); }} />}
      </Modal>
      <Modal open={Boolean(open)} onClose={() => setOpenId(null)} title={open ? `${open.type}: ${formatDay(open.date)}` : ''} className="max-w-2xl">
        {open && <CaseDialog key={open.id} item={open} data={data} onClose={() => setOpenId(null)} onSaved={() => { setOpenId(null); reload(); }} />}
      </Modal>
    </div>
  );
}
