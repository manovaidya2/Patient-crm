import { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { formatDay, formatMoney, todayDay } from '../../constants.js';
import { errorText } from '../../useHr.js';
import PersonSelect from '../../components/PersonSelect.jsx';
import { DataTable, Field, Loading, Notice, StatTile, inputClass } from '../../components/HrUi.jsx';
import DeleteRecord from '../../components/DeleteRecord.jsx';

// Salary advances: recovered month by month in payroll (each approved payroll records what it took), closing by
// themselves when nothing is owed.
export default function Advances({ personId = '' }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const load = useCallback(() => api.get('/hr/attendance/advances', { skipCache: true })
    .then(({ data }) => { setList(data.advances); setError(''); })
    .catch((err) => setError(errorText(err, 'Advances could not be loaded.'))), []);
  useEffect(() => { load(); }, [load]);

  const save = async (event) => {
    event.preventDefault();
    setBusy(true); setFormError(''); setNotice('');
    try {
      const { id, ...body } = form;
      if (id) await api.patch(`/hr/attendance/advances/${id}`, { recoveryPerMonth: body.recoveryPerMonth, reason: body.reason, ...(body.status !== form.was ? { status: body.status } : {}), ...(body.canAmount ? { amount: body.amount } : {}) });
      else await api.post('/hr/attendance/advances', body);
      setForm(null); setNotice('Advance saved.');
      await load();
    } catch (err) { setFormError(errorText(err)); } finally { setBusy(false); }
  };

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!list) return <Loading>Loading advances...</Loading>;
  const rows = list.filter((a) => !personId || a.personId === personId || a.profileId === personId);
  const active = rows.filter((a) => a.status === 'Active');
  return (
    <div className="space-y-4">
      <Notice>Advances are recovered by themselves in payroll, the monthly amount each month, up to what is still owed. An advance closes when it is fully recovered; closing one with money still owed (writing it off) is for the HR Admin.</Notice>
      {notice && <Notice tone="good">{notice}</Notice>}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid flex-1 grid-cols-2 gap-3 sm:max-w-md">
          <StatTile label="Active advances" value={active.length} />
          <StatTile label="Still owed" value={formatMoney(active.reduce((s, a) => s + a.balance, 0))} />
        </div>
        <Button onClick={() => { setFormError(''); setForm({ person: personId || '', date: todayDay(), amount: '', recoveryPerMonth: '', reason: '' }); }}><Plus size={15} />Add advance</Button>
      </div>
      <DataTable rows={rows} empty="No advance given yet." columns={[
        { key: 'name', label: 'Person', render: (a) => <span className="font-semibold">{a.name}</span> },
        { key: 'date', label: 'Given', render: (a) => formatDay(a.date) },
        { key: 'amount', label: 'Amount', align: 'right', render: (a) => formatMoney(a.amount) },
        { key: 'rec', label: 'A month', align: 'right', render: (a) => formatMoney(a.recoveryPerMonth) },
        { key: 'recovered', label: 'Recovered', align: 'right', render: (a) => <span title={a.recoveries.map((r) => `${r.label}: ₹${r.amount}`).join(', ')}>{formatMoney(a.recovered)}</span> },
        { key: 'balance', label: 'Owed', align: 'right', render: (a) => <span className={a.balance ? 'font-bold' : 'text-charcoal/45'}>{formatMoney(a.balance)}</span> },
        { key: 'reason', label: 'Reason', render: (a) => <span className="text-charcoal/65">{a.reason}</span> },
        { key: 'status', label: 'Status', render: (a) => <Badge tone={a.status === 'Active' ? 'amber' : 'inactive'}>{a.status}</Badge> },
        { key: 'edit', label: '', render: (a) => <span className="flex justify-end gap-1"><Button size="sm" variant="outline" aria-label="Edit advance" onClick={() => { setFormError(''); setForm({ id: a.id, name: a.name, amount: a.amount, canAmount: a.recovered === 0, recoveryPerMonth: a.recoveryPerMonth, reason: a.reason, status: a.status, was: a.status, balance: a.balance }); }}><Pencil size={13} /></Button><DeleteRecord kind="advance" id={a.id} name={`Advance of ${a.name}`} label="" onDeleted={(message) => { setNotice(message); load(); }} /></span> },
      ]} />

      <Modal open={Boolean(form)} onClose={() => !busy && setForm(null)} title={form?.id ? `Advance: ${form.name}` : 'Add advance'}>
        {form && (
          <form onSubmit={save} className="space-y-4">
            {!form.id && <Field label="Person" required><PersonSelect value={form.person} onChange={(person) => setForm({ ...form, person })} required /></Field>}
            {!form.id && <Field label="Date given" required><input className={inputClass} type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Amount ₹" required hint={form.id && !form.canAmount ? 'Recovery has started' : undefined}><input className={inputClass} type="number" min={1} required disabled={Boolean(form.id) && !form.canAmount} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
              <Field label="Recover a month ₹" required><input className={inputClass} type="number" min={1} required value={form.recoveryPerMonth} onChange={(e) => setForm({ ...form, recoveryPerMonth: e.target.value })} /></Field>
            </div>
            <Field label="Reason"><input className={inputClass} maxLength={300} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field>
            {form.id && (
              <Field label="Status" hint={form.status === 'Closed' && form.balance > 0 ? `${formatMoney(form.balance)} is still owed: closing writes it off (HR Admin only).` : undefined}>
                <select className={inputClass} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option value="Active">Active</option><option value="Closed">Closed</option></select>
              </Field>
            )}
            {formError && <Notice tone="error">{formError}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4"><Button variant="outline" onClick={() => setForm(null)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy || (!form.id && !form.person)}>{busy ? 'Saving...' : 'Save'}</Button></div>
          </form>
        )}
      </Modal>
    </div>
  );
}
