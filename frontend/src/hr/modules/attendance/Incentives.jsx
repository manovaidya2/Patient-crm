import { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { ROLE_FAMILIES, formatMoney, todayDay } from '../../constants.js';
import { errorText } from '../../useHr.js';
import PersonSelect from '../../components/PersonSelect.jsx';
import { DataTable, Empty, Field, Loading, Notice, Panel, inputClass } from '../../components/HrUi.jsx';
import DeleteRecord from '../../components/DeleteRecord.jsx';

const PAYOUTS = ['Per unit', 'Fixed amount', 'Percent of value'];
const blankRule = { roleFamily: 'counsellor', metric: '', from: 1, to: 999, payout: 'Per unit', value: '' };

// Incentive rules (slabs per role family and metric) and the monthly entries they pay on. Payable amounts flow into
// the payroll of that month by themselves.
export default function Incentives({ month: wanted, onMonth, personId = '' }) {
  const month = /^\d{4}-\d{2}$/.test(wanted) ? wanted : todayDay().slice(0, 7);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [rule, setRule] = useState(null);
  const [entry, setEntry] = useState(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const load = useCallback(() => api.get('/hr/attendance/incentives', { params: { month }, skipCache: true })
    .then(({ data: body }) => { setData(body); setError(''); })
    .catch((err) => setError(errorText(err, 'Incentives could not be loaded.'))), [month]);
  useEffect(() => { setData(null); load(); }, [load]);

  const send = async (request, message, close) => {
    setBusy(true); setFormError(''); setNotice('');
    try { await request(); close(); setNotice(message); await load(); } catch (err) { setFormError(errorText(err)); } finally { setBusy(false); }
  };
  const saveRule = (e) => { e.preventDefault(); const { id, ...body } = rule; send(() => (id ? api.patch(`/hr/attendance/incentives/rules/${id}`, body) : api.post('/hr/attendance/incentives/rules', body)), 'Rule saved.', () => setRule(null)); };
  const saveEntry = (e) => { e.preventDefault(); const { id, ...body } = entry; send(() => (id ? api.patch(`/hr/attendance/incentives/entries/${id}`, body) : api.post('/hr/attendance/incentives/entries', { ...body, month })), 'Entry saved.', () => setEntry(null)); };
  const toggle = async (r) => { setError(''); try { await api.patch(`/hr/attendance/incentives/rules/${r.id}`, { active: !r.active }); await load(); } catch (err) { setError(errorText(err)); } };

  if (error && !data) return <Notice tone="error">{error}</Notice>;
  const mine = (x) => !personId || x.personId === personId || x.profileId === personId;
  return (
    <div className="space-y-5">
      <Notice>Slabs stack: with 1-10 at ₹500 a unit and 11 and up at ₹800, 14 conversions pay 10 × 500 + 4 × 800 = ₹8,200. An entry's metric must match the rule's metric.</Notice>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block"><span className="mb-1 block text-[12.5px] font-semibold text-charcoal">Month</span>
          <input className={`${inputClass} w-44`} type="month" value={month} onChange={(e) => e.target.value && onMonth(e.target.value)} />
        </label>
      </div>
      {notice && <Notice tone="good">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {!data && <Loading>Loading incentives...</Loading>}
      {data && (
        <>
          {data.frozen && <Notice tone="warn">Payroll for {data.label} is approved: its entries are locked.</Notice>}
          <div className="grid gap-5 xl:grid-cols-2">
            <Panel title="Incentive rules" action={<Button size="sm" onClick={() => { setFormError(''); setRule({ ...blankRule }); }}><Plus size={13} />Add rule</Button>}>
              <DataTable rows={data.rules} empty="No rule yet." columns={[
                { key: 'roleFamilyName', label: 'Role family' },
                { key: 'metric', label: 'Metric', render: (r) => <span className="font-semibold">{r.metric}</span> },
                { key: 'range', label: 'Units', render: (r) => `${r.from} to ${r.to >= 999999 ? 'any' : r.to}` },
                { key: 'pays', label: 'Pays', render: (r) => (r.payout === 'Percent of value' ? `${r.value}% of value` : `${formatMoney(r.value)} ${r.payout === 'Per unit' ? 'a unit' : 'fixed'}`) },
                { key: 'on', label: '', render: (r) => <span className="flex justify-end gap-1.5">{!r.active && <Badge tone="inactive">Off</Badge>}<Button size="sm" variant="outline" onClick={() => toggle(r)}>{r.active ? 'Switch off' : 'Switch on'}</Button><Button size="sm" variant="outline" aria-label="Edit rule" onClick={() => { setFormError(''); setRule({ ...r }); }}><Pencil size={13} /></Button><DeleteRecord kind="incentiveRule" id={r.id} name={r.metric} label="" onDeleted={(message) => { setNotice(message); load(); }} /></span> },
              ]} />
            </Panel>
            <Panel title={`Entries for ${data.label}`} action={!data.frozen && <Button size="sm" onClick={() => { setFormError(''); setEntry({ person: personId || '', metric: data.metrics[0] || '', achieved: '', note: '' }); }}><Plus size={13} />Add entry</Button>}>
              <DataTable rows={data.entries.filter(mine)} empty="No entry this month." columns={[
                { key: 'name', label: 'Person', render: (x) => <span className="font-semibold">{x.name}</span> },
                { key: 'metric', label: 'Metric' },
                { key: 'achieved', label: 'Achieved', align: 'right' },
                { key: 'note', label: 'Note', render: (x) => <span className="text-charcoal/65">{x.note}</span> },
                { key: 'edit', label: '', render: (x) => (data.frozen ? null : <span className="flex justify-end gap-1"><Button size="sm" variant="outline" aria-label="Edit entry" onClick={() => { setFormError(''); setEntry({ id: x.id, metric: x.metric, achieved: x.achieved, note: x.note, name: x.name }); }}><Pencil size={13} /></Button><DeleteRecord kind="incentiveEntry" id={x.id} name={`${x.metric} of ${x.name}`} label="" onDeleted={(message) => { setNotice(message); load(); }} /></span>) },
              ]} />
            </Panel>
          </div>
          <Panel title={`Incentive payable in ${data.label}`} hint="Goes into that month's payroll by itself.">
            {!data.payable.filter(mine).length ? <Empty>Nothing payable yet.</Empty> : (
              <ul className="divide-y divide-[#F0E8D8]">{data.payable.filter(mine).map((p) => <li key={p.profileId} className="flex justify-between py-2 text-sm"><span className="font-semibold text-charcoal">{p.name}</span><span className="font-bold tabular-nums">{formatMoney(p.amount)}</span></li>)}</ul>
            )}
          </Panel>
        </>
      )}

      <Modal open={Boolean(rule)} onClose={() => !busy && setRule(null)} title={rule?.id ? 'Edit incentive rule' : 'Add incentive rule'}>
        {rule && (
          <form onSubmit={saveRule} className="space-y-4">
            <Field label="Role family" required><select className={inputClass} value={rule.roleFamily} onChange={(e) => setRule({ ...rule, roleFamily: e.target.value })}>{ROLE_FAMILIES.map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}</select></Field>
            <Field label="Metric" required hint="For example: Package conversions"><input className={inputClass} required maxLength={80} value={rule.metric} onChange={(e) => setRule({ ...rule, metric: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="From (units)"><input className={inputClass} type="number" min={0} value={rule.from} onChange={(e) => setRule({ ...rule, from: e.target.value })} /></Field>
              <Field label="To (units)" hint="Empty = no upper limit"><input className={inputClass} type="number" min={0} value={rule.to >= 999999 ? '' : rule.to} onChange={(e) => setRule({ ...rule, to: e.target.value })} /></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Payout"><select className={inputClass} value={rule.payout} onChange={(e) => setRule({ ...rule, payout: e.target.value })}>{PAYOUTS.map((p) => <option key={p} value={p}>{p}</option>)}</select></Field>
              <Field label={rule.payout === 'Percent of value' ? 'Percent' : 'Amount ₹'} required><input className={inputClass} type="number" min={0} step="any" required value={rule.value} onChange={(e) => setRule({ ...rule, value: e.target.value })} /></Field>
            </div>
            {formError && <Notice tone="error">{formError}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4"><Button variant="outline" onClick={() => setRule(null)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save rule'}</Button></div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(entry)} onClose={() => !busy && setEntry(null)} title={entry?.id ? `Edit entry: ${entry.name}` : `Add entry for ${data?.label || ''}`}>
        {entry && (
          <form onSubmit={saveEntry} className="space-y-4">
            {!entry.id && <Field label="Person" required><PersonSelect value={entry.person} onChange={(person) => setEntry({ ...entry, person })} required /></Field>}
            <Field label="Metric" required hint="Must match a rule's metric.">
              <input className={inputClass} list="incentive-metrics" required maxLength={80} value={entry.metric} onChange={(e) => setEntry({ ...entry, metric: e.target.value })} />
              <datalist id="incentive-metrics">{(data?.metrics || []).map((m) => <option key={m} value={m} />)}</datalist>
            </Field>
            <Field label="Achieved (units or value)" required><input className={inputClass} type="number" min={0} step="any" required value={entry.achieved} onChange={(e) => setEntry({ ...entry, achieved: e.target.value })} /></Field>
            <Field label="Note"><input className={inputClass} maxLength={300} value={entry.note} onChange={(e) => setEntry({ ...entry, note: e.target.value })} /></Field>
            {formError && <Notice tone="error">{formError}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4"><Button variant="outline" onClick={() => setEntry(null)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy || (!entry.id && !entry.person)}>{busy ? 'Saving...' : 'Save entry'}</Button></div>
          </form>
        )}
      </Modal>
    </div>
  );
}
