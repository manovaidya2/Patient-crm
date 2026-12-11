import { useEffect, useState } from 'react';
import { Pencil, Plus, Power } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { errorText } from '../../useHr.js';
import { Field, Loading, Notice, inputClass } from '../../components/HrUi.jsx';

const FREQ = { d: 'Daily', w: 'Weekly', m: 'Monthly' };
const LEVEL = { staff: 'HR', admin: 'HR Admin' };

// The recurring tasks of the HR team (HR Admin / Super Admin): add, change, switch off. Switched-off tasks keep
// their history.
export default function TaskLibrary({ onClose }) {
  const [data, setData] = useState(null);
  const [level, setLevel] = useState('staff');
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = () => api.get('/hr/ops/tasks', { skipCache: true }).then(({ data: body }) => setData(body)).catch((err) => setError(errorText(err)));
  useEffect(() => { load(); }, []);

  const save = async (body, id) => {
    setBusy(true); setError('');
    try { if (id) await api.patch(`/hr/ops/tasks/${id}`, body); else await api.post('/hr/ops/tasks', body); setForm(null); await load(); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  const list = (data?.tasks || []).filter((t) => t.forLevel === level);

  return (
    <Modal open onClose={() => !busy && onClose()} title={form ? (form.id ? 'Edit recurring task' : 'Add a recurring task') : 'Recurring tasks'} className="max-w-3xl">
      {!data && !error && <Loading />}
      {error && <div className="mb-3"><Notice tone="error">{error}</Notice></div>}
      {data && !form && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1.5" role="tablist">
              {Object.entries(LEVEL).map(([key, name]) => <button key={key} type="button" role="tab" aria-selected={level === key} onClick={() => setLevel(key)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${level === key ? 'border-teal-700 bg-teal-700 text-white' : 'border-cardline bg-white text-charcoal/75'}`}>{name}</button>)}
            </div>
            <Button size="sm" onClick={() => setForm({ text: '', freq: 'd', forLevel: level, proof: 'note', group: '' })}><Plus size={14} />Add task</Button>
          </div>
          <ul className="max-h-[60vh] divide-y divide-[#F0E8D8] overflow-y-auto">
            {list.map((t) => (
              <li key={t.id} className={`flex items-start gap-3 py-2.5 ${t.active ? '' : 'opacity-55'}`}>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] text-charcoal">{t.text}</span>
                  <span className="mt-1 flex flex-wrap gap-1.5 text-[11.5px] text-charcoal/55">
                    {FREQ[t.freq]} · {t.group} · {t.auto ? <Badge tone="teal">Checked by system</Badge> : data.proofTypes[t.proof]?.name}
                    {!t.active && <Badge tone="inactive">Switched off</Badge>}
                  </span>
                </span>
                <span className="flex shrink-0 gap-1">
                  <button type="button" aria-label="Edit" title="Edit" className="rounded-md p-1.5 text-charcoal/55 hover:bg-offwhite-200" onClick={() => setForm({ id: t.id, text: t.text, freq: t.freq, forLevel: t.forLevel, proof: t.proof, group: t.group, auto: t.auto })}><Pencil size={14} /></button>
                  <button type="button" aria-label={t.active ? 'Switch off' : 'Switch on'} title={t.active ? 'Switch off' : 'Switch on'} disabled={busy} className="rounded-md p-1.5 text-charcoal/55 hover:bg-offwhite-200" onClick={() => save({ active: !t.active }, t.id)}><Power size={14} /></button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {form && (
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); const { id, auto, ...body } = form; if (auto) delete body.proof; save(body, id); }}>
          <Field label="Task" required><textarea className={`${inputClass} min-h-[80px]`} required minLength={5} maxLength={600} value={form.text} onChange={(event) => setForm({ ...form, text: event.target.value })} autoFocus /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="How often"><select className={inputClass} value={form.freq} onChange={(event) => setForm({ ...form, freq: event.target.value })}>{Object.entries(FREQ).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="Who does it"><select className={inputClass} value={form.forLevel} onChange={(event) => setForm({ ...form, forLevel: event.target.value })}>{Object.entries(LEVEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            {!form.auto && <Field label="Proof asked when ticking"><select className={inputClass} value={form.proof} onChange={(event) => setForm({ ...form, proof: event.target.value })}>{Object.entries(data.proofTypes).map(([k, v]) => <option key={k} value={k}>{v.name}</option>)}</select></Field>}
            <Field label="Group or time block"><input className={inputClass} maxLength={60} value={form.group} onChange={(event) => setForm({ ...form, group: event.target.value })} placeholder="General" /></Field>
          </div>
          {form.auto && <Notice>This task ticks itself when the system sees the work done, so it never asks for proof.</Notice>}
          <div className="flex justify-end gap-2 border-t border-cardline pt-4">
            <Button variant="outline" onClick={() => setForm(null)} disabled={busy}>Back</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save task'}</Button>
          </div>
        </form>
      )}
      {!form && <div className="mt-4 flex justify-end border-t border-cardline pt-4"><Button variant="outline" onClick={onClose}>Close</Button></div>}
    </Modal>
  );
}
