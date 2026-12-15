import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import api from '../../../api/axios.js';
import { useHrLive } from '../../useHrLive.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { formatDay, formatStamp, todayDay } from '../../constants.js';
import { errorText } from '../../useHr.js';
import PersonSelect from '../../components/PersonSelect.jsx';
import { DataTable, Empty, Field, Loading, Notice, Panel, inputClass } from '../../components/HrUi.jsx';
import DeleteRecord from '../../components/DeleteRecord.jsx';
import { days } from './shared.js';

const STATUS_TONE = { Pending: 'orange', Approved: 'green', Rejected: 'danger', Cancelled: 'inactive' };
const blank = () => ({ person: '', type: '', from: todayDay(), to: todayDay(), halfDay: false, reason: '' });
const range = (l) => `${formatDay(l.from, { day: 'numeric', month: 'short' })}${l.to !== l.from ? ` to ${formatDay(l.to, { day: 'numeric', month: 'short', year: 'numeric' })}` : `, ${l.from.slice(0, 4)}`}`;

// Leave requests: HR records them and decides them (later a senior will decide). Approving marks the days and puts
// the leave on the Care Schedule for people with a login.
export default function LeaveRequests({ personId = '' }) {
  const [leaves, setLeaves] = useState(null);
  const [balances, setBalances] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState('');
  const [form, setForm] = useState(null);
  const [decide, setDecide] = useState(null); // { leave, action, note }
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const load = useCallback(() => Promise.all([
    api.get('/hr/attendance/leaves', { skipCache: true }),
    api.get('/hr/attendance/balances', { skipCache: true }),
  ]).then(([l, b]) => { setLeaves(l.data.leaves); setBalances(b.data); setError(''); })
    .catch((err) => setError(errorText(err, 'Leave could not be loaded. Check the connection and reload.'))), []);
  useEffect(() => { load(); }, [load]);
  // Live: a new leave request, or a decision taken by someone else, shows without a page refresh.
  useHrLive(() => { load(); }, ['attendance']);

  const types = balances?.types || [];
  // ?person: that person's leave only (the leave list knows them by their HR record id).
  const profileId = personId ? balances?.rows.find((r) => r.id === personId || r.profileId === personId)?.profileId || personId : '';
  const theirs = (leaves || []).filter((l) => !personId || l.profileId === profileId);
  const pending = theirs.filter((l) => l.status === 'Pending');
  const shown = theirs.filter((l) => !filter || l.status === filter);
  const balanceOf = useMemo(() => (personId, code) => balances?.rows.find((r) => r.id === personId)?.balances.find((b) => b.code === code) || null, [balances]);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true); setFormError('');
    try {
      await api.post('/hr/attendance/leaves', { ...form, to: form.halfDay ? form.from : form.to });
      setForm(null); setNotice('Leave request saved. Approve or reject it below.');
      await load();
    } catch (err) { setFormError(errorText(err)); } finally { setBusy(false); }
  };
  const act = async (event) => {
    event?.preventDefault();
    setBusy(true); setFormError('');
    try {
      await api.post(`/hr/attendance/leaves/${decide.leave.id}/${decide.action}`, { note: decide.note });
      setNotice({ approve: 'Leave approved: the days are marked.', reject: 'Leave rejected.', cancel: 'Leave cancelled.' }[decide.action]);
      setDecide(null);
      await load();
    } catch (err) { setFormError(errorText(err)); } finally { setBusy(false); }
  };
  const ask = (leave, action) => { setFormError(''); setNotice(''); setDecide({ leave, action, note: '' }); };

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!leaves) return <Loading>Loading leave...</Loading>;
  const chosen = form?.person && form?.type ? balanceOf(form.person, form.type) : null;

  return (
    <div className="space-y-5">
      {notice && <Notice tone="good">{notice}</Notice>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-charcoal/65">HR decides leave for now. Later the person's senior will.</p>
        <Button onClick={() => { setFormError(''); setNotice(''); setForm({ ...blank(), person: personId ? balances?.rows.find((r) => r.id === personId || r.profileId === personId)?.id || '' : '', type: types[0]?.code || '' }); }}><Plus size={15} />Apply for leave</Button>
      </div>

      <Panel title={`Waiting for approval${pending.length ? ` (${pending.length})` : ''}`}>
        {!pending.length && <Empty>No leave is waiting.</Empty>}
        <ul className="-my-1 divide-y divide-[#F0E8D8]">
          {pending.map((leave) => {
            const balance = balanceOf(balances?.rows.find((r) => r.profileId === leave.profileId)?.id, leave.type);
            return (
              <li key={leave.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-charcoal">{leave.employeeName}: {leave.type} · {range(leave)} <span className="font-normal text-charcoal/60">({leave.halfDay ? 'half day' : days(leave.days)})</span></p>
                  <p className="text-xs text-charcoal/60">{[leave.reason, `asked through ${leave.requestedByName || 'HR'}`, balance && balance.left !== null ? `${balance.left} ${leave.type} left` : ''].filter(Boolean).join(' · ')}</p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => ask(leave, 'approve')}><Check size={13} />Approve</Button>
                  <Button size="sm" variant="outline" onClick={() => ask(leave, 'reject')}><X size={13} />Reject</Button>
                </div>
              </li>
            );
          })}
        </ul>
      </Panel>

      <Panel title="All leave requests" action={(
        <select aria-label="Filter by status" className={`${inputClass} w-36`} value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">All</option>{['Pending', 'Approved', 'Rejected', 'Cancelled'].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      )}>
        <DataTable rows={shown} empty="No leave requests yet." columns={[
          { key: 'employeeName', label: 'Person', render: (l) => <span className="font-semibold">{l.employeeName}</span> },
          { key: 'type', label: 'Type', render: (l) => `${l.type}${l.paid ? '' : ' (unpaid)'}` },
          { key: 'dates', label: 'Dates', render: (l) => range(l) },
          { key: 'days', label: 'Days', align: 'right', render: (l) => (l.halfDay ? '½' : l.days) },
          { key: 'reason', label: 'Reason', render: (l) => <span className="text-charcoal/70">{l.reason}</span> },
          { key: 'status', label: 'Status', render: (l) => <span className="flex flex-wrap items-center gap-1"><Badge tone={STATUS_TONE[l.status]}>{l.status}</Badge>{l.onCareSchedule && l.status === 'Approved' && <Badge tone="teal">On Care Schedule</Badge>}</span> },
          { key: 'by', label: 'Decided by', render: (l) => <span className="text-xs text-charcoal/60">{l.decidedByName ? `${l.decidedByName}, ${formatStamp(l.decidedAt)}` : l.cancelledByName ? `Cancelled by ${l.cancelledByName}` : ''}{l.decisionNote ? ` · ${l.decisionNote}` : ''}</span> },
          { key: 'act', label: '', render: (l) => <span className="flex justify-end gap-1">{['Pending', 'Approved'].includes(l.status) && <Button size="sm" variant="outline" onClick={() => ask(l, 'cancel')}>Cancel</Button>}<DeleteRecord kind="leave" id={l.id} name={`Leave of ${l.employeeName}`} label="" onDeleted={(message) => { setNotice(message); load(); }} /></span> },
        ]} />
      </Panel>

      <Modal open={Boolean(form)} onClose={() => !busy && setForm(null)} title="Apply for leave">
        {form && (
          <form onSubmit={submit} className="space-y-4">
            <Field label="Person" required><PersonSelect value={form.person} onChange={(person) => setForm({ ...form, person })} required /></Field>
            <Field label="Leave type" required>
              <select className={inputClass} required value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                {types.map((t) => <option key={t.code} value={t.code}>{t.code} · {t.name}{t.paid === false ? ' (unpaid)' : ''}</option>)}
              </select>
            </Field>
            {chosen && <p className="-mt-2 text-xs text-charcoal/65">{chosen.left === null ? `${chosen.name} keeps no balance. ${chosen.used} used this year.` : `${chosen.left} day(s) left now (${chosen.accrued} earned this year, ${chosen.used} used${chosen.pending ? `, ${chosen.pending} waiting` : ''}).`}</p>}
            <label className="flex items-center gap-2 text-sm text-charcoal"><input type="checkbox" checked={form.halfDay} onChange={(e) => setForm({ ...form, halfDay: e.target.checked, to: form.from })} />Half day</label>
            <div className="grid grid-cols-2 gap-3">
              <Field label={form.halfDay ? 'Date' : 'From'} required><input className={inputClass} type="date" required value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value, to: form.halfDay || e.target.value > form.to ? e.target.value : form.to })} /></Field>
              {!form.halfDay && <Field label="To" required><input className={inputClass} type="date" required min={form.from} value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} /></Field>}
            </div>
            <Field label="Reason"><textarea className={`${inputClass} min-h-[64px]`} maxLength={500} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field>
            <p className="text-xs text-charcoal/55">Weekly offs and holidays inside the dates are not counted.</p>
            {formError && <Notice tone="error">{formError}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => setForm(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy || !form.person}>{busy ? 'Saving...' : 'Save request'}</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(decide)} onClose={() => !busy && setDecide(null)} title={decide ? { approve: 'Approve leave', reject: 'Reject leave', cancel: 'Cancel leave' }[decide.action] : ''}>
        {decide && (
          <form onSubmit={act} className="space-y-4">
            <p className="text-sm text-charcoal">{decide.leave.employeeName}: {decide.leave.type} · {range(decide.leave)} ({decide.leave.halfDay ? 'half day' : days(decide.leave.days)})</p>
            {decide.action === 'approve' && <p className="text-xs text-charcoal/65">The days are marked as {decide.leave.paid ? 'paid' : 'unpaid'} leave. For someone with a login, the leave also shows on the Care Schedule.</p>}
            {decide.action === 'cancel' && decide.leave.status === 'Approved' && <p className="text-xs text-charcoal/65">The leave days are cleared from the register and taken off the Care Schedule.</p>}
            {decide.action !== 'cancel' && <Field label="Note"><input className={inputClass} maxLength={300} value={decide.note} onChange={(e) => setDecide({ ...decide, note: e.target.value })} placeholder="Optional" /></Field>}
            {formError && <Notice tone="error">{formError}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => setDecide(null)} disabled={busy}>Back</Button>
              <Button type="submit" variant={decide.action === 'approve' ? 'primary' : 'danger'} disabled={busy}>{busy ? 'Saving...' : { approve: 'Approve', reject: 'Reject', cancel: 'Cancel leave' }[decide.action]}</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
