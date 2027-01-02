import { useState } from 'react';
import api from '../../api/axios.js';
import Button from '../ui/Button.jsx';
import { poInput } from '../purchaseOrders/CreatePurchaseOrderModal.jsx';

// The chits are written by themselves from the formulation sheet. At "Primary packing & chits" the Medicine Department
// corrects what came wrong on one (when it is taken, the dose text, the small note). The sheet is not changed; the
// chit shows what it said before and who corrected it.
const dateTime = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const FIELDS = [['when', 'Timing'], ['dose', 'Dose'], ['note', 'Note']];
const devanagari = { fontFamily: '"Noto Sans Devanagari", system-ui, sans-serif' };

// Under a corrected chit: who corrected it, and what the sheet said.
export function ChitCorrection({ chit }) {
  const edit = chit.edited;
  if (!edit?.was) return null;
  const rows = FIELDS.filter(([key]) => String(edit.was[key] || '') !== String(chit[key] || ''));
  return (
    <div className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] leading-snug text-amber-900 print:hidden">
      <p className="font-bold">Corrected by {edit.byName || 'the Medicine Department'}{edit.at ? `, ${dateTime(edit.at)}` : ''}</p>
      {rows.map(([key, label]) => <p key={key} className="whitespace-pre-line" style={devanagari}>{label} on the sheet: {edit.was[key] || '(empty)'}</p>)}
    </div>
  );
}

// The form that takes the place of the chit while it is corrected.
export function ChitEditForm({ job, chit, onSaved, onError, onClose }) {
  const [form, setForm] = useState({ when: chit.when || '', dose: chit.dose || '', note: chit.note || '' });
  const [allPacks, setAllPacks] = useState(true);
  const [busy, setBusy] = useState(false);
  const packs = (job.chits || []).filter((c) => c.itemKey === chit.itemKey).length;
  const set = (key) => (e) => setForm((old) => ({ ...old, [key]: e.target.value }));
  const same = FIELDS.every(([key]) => form[key].trim() === String(chit[key] || '').trim());
  const save = async (e) => {
    e.preventDefault();
    setBusy(true); onError('');
    try {
      const { data } = await api.patch(`/medicine-jobs/${job.id}/chits/${encodeURIComponent(chit.key)}`, { ...form, allPacks });
      onSaved(data.job, 'Chit corrected. Tick it once it is on its pack.');
    } catch (err) { onError(err.response?.data?.message || 'Could not save the chit'); setBusy(false); }
  };
  return (
    <form onSubmit={save} className="space-y-2 rounded-2xl border-[3px] border-dashed border-[#5F4B7E] bg-white p-3 print:hidden">
      <p className="text-sm font-bold text-charcoal">Correct chit {chit.chitNo}: {chit.name} <span className="font-normal text-charcoal/60">· pack {chit.n}/{chit.of}</span></p>
      <label className="block text-xs font-semibold text-charcoal/70">When it is taken
        <input className={`${poInput} mt-1 w-full`} style={devanagari} required maxLength={120} value={form.when} onChange={set('when')} autoFocus />
      </label>
      <label className="block text-xs font-semibold text-charcoal/70">Dose, as it is printed on the chit
        <textarea className={`${poInput} mt-1 w-full`} style={devanagari} required rows={4} maxLength={600} value={form.dose} onChange={set('dose')} />
      </label>
      <label className="block text-xs font-semibold text-charcoal/70">Small note under the dose (optional)
        <input className={`${poInput} mt-1 w-full`} style={devanagari} maxLength={200} value={form.note} onChange={set('note')} />
      </label>
      {packs > 1 && <label className="flex items-center gap-2 text-xs font-semibold text-charcoal"><input type="checkbox" className="h-4 w-4 accent-[#5F4B7E]" checked={allPacks} onChange={(e) => setAllPacks(e.target.checked)} />Change all {packs} packs of this medicine</label>}
      <p className="text-[11px] text-charcoal/60">Only the chit of this patient changes. The formulation sheet stays as the doctor sent it, and the chit shows what it said before.</p>
      <div className="flex gap-2"><Button type="submit" size="sm" disabled={busy || same || !form.when.trim() || !form.dose.trim()}>{busy ? 'Saving…' : 'Save chit'}</Button><Button type="button" size="sm" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button></div>
    </form>
  );
}
