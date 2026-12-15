import { useEffect, useMemo, useState } from 'react';
import { FlaskConical, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import api from '../../api/axios.js';
import Button from '../ui/Button.jsx';
import Badge from '../ui/Badge.jsx';
import { FieldLabel, poInput } from '../purchaseOrders/CreatePurchaseOrderModal.jsx';

const num = (v) => (Number.isInteger(Number(v)) ? String(v) : String(Math.round(Number(v) * 1000) / 1000));
const dateTime = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const ErrorText = ({ children }) => (children ? <p role="alert" className="rounded-lg bg-[#8C3B2E]/8 px-3 py-2 text-sm text-[#8C3B2E]">{children}</p> : null);

// The formula of one medicine: what `per` units of it are made of. Saved as a new version each time.
function FormulaEditor({ medicine, components, onSaved, onCancel }) {
  const [per, setPer] = useState(String(medicine.formula?.per ?? 100));
  const [rows, setRows] = useState(() => (medicine.formula?.ingredients || []).map((g) => ({ id: g.id, qty: String(g.qty) })));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const byId = useMemo(() => new Map(components.map((c) => [c.id, c])), [components]);
  const free = (current) => components.filter((c) => c.id === current || !rows.some((r) => r.id === c.id));
  const setRow = (index, patch) => setRows((list) => list.map((r, n) => (n === index ? { ...r, ...patch } : r)));
  const blocker = !(Number(per) > 0) ? `Enter how much ${medicine.name} the formula is for.`
    : !rows.length ? 'Add at least one component.'
      : rows.some((r) => !r.id) ? 'Choose the component in every row, or remove the empty row.'
        : rows.some((r) => !(Number(r.qty) > 0)) ? 'Enter a quantity above 0 for every component.' : '';
  const save = async () => {
    setBusy(true); setError('');
    try {
      const { data } = await api.put(`/stocks/${medicine.id}/formula`, { per, ingredients: rows, note });
      onSaved(data.message || 'Formula saved.');
    } catch (err) { setError(err.response?.data?.message || 'Could not save the formula'); } finally { setBusy(false); }
  };
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-3 rounded-lg border-2 border-amber-300 bg-amber-50/40 p-4">
      <p className="text-sm font-bold text-charcoal">Formula of {medicine.name} <span className="font-mono text-xs font-normal text-charcoal/55">{medicine.code}</span></p>
      <FieldLabel label={`This formula is for how much of the medicine? (${medicine.unit})`} required className="sm:max-w-xs">
        <input className={poInput} type="number" min="0" step="0.001" value={per} onChange={(e) => setPer(e.target.value)} />
      </FieldLabel>
      {!components.length && <p className="rounded-lg bg-[#FFF7ED] px-3 py-2 text-xs font-semibold text-[#9A3412]">There are no components yet. Add them in the Components tab first.</p>}
      <div className="space-y-2">
        {rows.map((r, index) => {
          const c = byId.get(r.id);
          return (
            <div key={index} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 rounded-lg border border-cardline bg-white p-2 sm:grid-cols-[minmax(0,1fr)_150px_auto]">
              <FieldLabel label={`Component ${index + 1}`} required className="col-span-2 sm:col-span-1">
                <select className={poInput} value={r.id} onChange={(e) => setRow(index, { id: e.target.value })}>
                  <option value="">Select a component</option>
                  {free(r.id).map((o) => <option key={o.id} value={o.id}>{o.code} - {o.name} ({o.unit})</option>)}
                </select>
              </FieldLabel>
              <FieldLabel label={`Quantity${c ? ` (${c.unit})` : ''}`} required>
                <input aria-label={`Component ${index + 1} quantity`} className={poInput} type="number" min="0" step="0.001" value={r.qty} onChange={(e) => setRow(index, { qty: e.target.value })} />
              </FieldLabel>
              <button type="button" className="rounded p-2 text-[#8C3B2E] hover:bg-red-50" aria-label={`Remove component ${index + 1}`} onClick={() => setRows((list) => list.filter((_, n) => n !== index))}><X size={15} /></button>
            </div>
          );
        })}
        <Button size="sm" variant="outline" disabled={rows.length >= 40 || rows.length >= components.length} onClick={() => setRows((list) => [...list, { id: '', qty: '' }])}><Plus size={13} />Add component</Button>
      </div>
      <FieldLabel label="Note (why it is set or changed)"><input className={poInput} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. As per Dr Garg" /></FieldLabel>
      <ErrorText>{error || blocker}</ErrorText>
      <div className="flex gap-2"><Button size="sm" disabled={busy || Boolean(blocker)} onClick={save}>{busy ? 'Saving...' : 'Save formula'}</Button><Button size="sm" variant="outline" onClick={onCancel}>Cancel</Button></div>
    </fieldset>
  );
}

// Combined Formulation tab of the Stocks page: every medicine, whether it has a formula, and the formula itself.
// `focusId`: the medicine to open (asked for from another tab).
export default function FormulaTab({ items, focusId = '', canEdit, onChanged }) {
  const medicines = useMemo(() => items.filter((i) => i.kind === 'medicine'), [items]);
  const components = useMemo(() => items.filter((i) => i.kind === 'component'), [items]);
  const [selectedId, setSelectedId] = useState(focusId);
  useEffect(() => { if (focusId) setSelectedId(focusId); }, [focusId]);
  // Finds a medicine in this list only (the search on top of the page looks through every tab).
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(false);
  const [tryQty, setTryQty] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const q = query.trim().toLowerCase();
  const shown = medicines.filter((m) => !q || [m.code, m.name, m.nameHindi].some((v) => String(v || '').toLowerCase().includes(q)));
  // Medicines with a formula first.
  const list = [...shown.filter((m) => m.formula), ...shown.filter((m) => !m.formula)];
  const medicine = medicines.find((m) => m.id === selectedId) || list[0] || null;
  useEffect(() => { setEditing(false); setError(''); setTryQty(''); }, [medicine?.id]);
  useEffect(() => { if (!notice) return undefined; const t = setTimeout(() => setNotice(''), 6000); return () => clearTimeout(t); }, [notice]);
  const saved = (message) => { setEditing(false); setNotice(message); onChanged(); };
  const remove = async () => {
    if (!window.confirm(`Remove the formula of ${medicine.code}? The medicine will be drawn on its own again. The formula stays in the history.`)) return;
    setError('');
    try { const { data } = await api.delete(`/stocks/${medicine.id}/formula`); saved(data.message || 'Formula removed.'); }
    catch (err) { setError(err.response?.data?.message || 'Could not remove the formula'); }
  };
  if (!medicines.length) return <p className="rounded-[14px] border border-[#E8DFCB] bg-white p-6 text-center text-sm text-charcoal/55">No medicines yet. Add them in the Medicines tab.</p>;
  const f = medicine?.formula;
  const amount = Number(tryQty) > 0 ? Number(tryQty) : f?.per;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[280px_minmax(0,1fr)]">
      <div className="min-w-0">
      <div className="relative mb-2"><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-charcoal/45" /><input className={`${poInput} !pl-9`} placeholder="Find a medicine" aria-label="Find a medicine in this list" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
      <ul className="max-h-[70vh] space-y-1.5 overflow-auto">
        {!list.length && <li className="rounded-lg border border-dashed border-cardline p-3 text-center text-sm text-charcoal/55">No medicine matches the search.</li>}
        {list.map((m) => (
          <li key={m.id}>
            <button type="button" aria-pressed={medicine?.id === m.id} onClick={() => setSelectedId(m.id)} className={`w-full rounded-lg border px-3 py-2 text-left ${medicine?.id === m.id ? 'border-sage bg-sage/10' : 'border-[#E8DFCB] bg-white hover:bg-[#FBF7ED]'}`}>
              <span className="block text-sm font-bold text-charcoal">{m.name}</span>
              <span className="flex flex-wrap items-center gap-1.5 text-xs text-charcoal/60"><span className="font-mono">{m.code}</span>{m.formula ? <Badge tone="teal">{m.formula.ingredients.length} components</Badge> : <Badge tone="inactive">No formula</Badge>}</span>
            </button>
          </li>
        ))}
      </ul>
      </div>
      {medicine && (
        <section className="min-w-0 space-y-3 rounded-[14px] border border-[#E8DFCB] bg-white p-4">
          {notice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">{notice}</p>}
          <ErrorText>{error}</ErrorText>
          {editing ? <FormulaEditor key={`${medicine.id}-${f?.version || 0}`} medicine={medicine} components={components} onSaved={saved} onCancel={() => setEditing(false)} />
            : !f ? (
              <div className="space-y-2">
                <h2 className="flex items-center gap-2 text-base font-bold text-charcoal"><FlaskConical size={17} />{medicine.name} <span className="font-mono text-xs font-normal text-charcoal/55">{medicine.code}</span></h2>
                <p className="text-sm text-charcoal/70">This medicine has no formula. It is drawn on its own: <b>{num(medicine.currentStock)} {medicine.unit}</b> in stock.</p>
                <p className="text-xs text-charcoal/55">If it is made of components, set its formula once. After that, whenever this medicine is used, the medicine and its components both go down by the formula.</p>
                {canEdit ? <Button size="sm" onClick={() => setEditing(true)}><Plus size={13} />Set formula</Button> : <p className="text-xs text-charcoal/50">The doctor, the Medicine Department or the admin sets the formula.</p>}
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="flex flex-wrap items-center gap-2 text-base font-bold text-charcoal"><FlaskConical size={17} />{medicine.name} <span className="font-mono text-xs font-normal text-charcoal/55">{medicine.code}</span><Badge tone="teal">v{f.version}</Badge></h2>
                    <p className="text-xs text-charcoal/55">{f.updatedByName ? `Set by ${f.updatedByName} on ${dateTime(f.updatedAt)}` : ''}{f.note ? ` · ${f.note}` : ''}</p>
                  </div>
                  {canEdit && <div className="flex gap-1.5"><Button size="sm" variant="outline" onClick={() => setEditing(true)}><Pencil size={13} />Change formula</Button><Button size="sm" variant="ghost" aria-label="Remove formula" title="Remove formula" onClick={remove}><Trash2 size={13} className="text-[#8C3B2E]" /></Button></div>}
                </div>
                <p className="font-display text-[15px] font-bold leading-relaxed text-charcoal">{num(f.per)} {medicine.unit} {medicine.name} = {f.ingredients.map((g) => `${g.name} ${num(g.qty)} ${g.unit}`).join(' + ')}</p>
                <FieldLabel label={`Try a quantity (${medicine.unit})`} className="sm:max-w-[220px]"><input className={poInput} type="number" min="0" step="0.001" placeholder={String(f.per)} value={tryQty} onChange={(e) => setTryQty(e.target.value)} /></FieldLabel>
                <div className="overflow-x-auto rounded-lg border border-cardline">
                  <table className="w-full text-sm">
                    <thead className="bg-[#FBF7ED] text-[10.5px] font-bold uppercase tracking-wide text-charcoal/60"><tr><th className="px-3 py-2 text-left">Component</th><th className="px-3 py-2 text-right">In {num(f.per)} {medicine.unit}</th><th className="px-3 py-2 text-right">For {num(amount)} {medicine.unit}</th><th className="px-3 py-2 text-right">In stock</th></tr></thead>
                    <tbody>{f.ingredients.map((g) => {
                      const need = Math.round((amount * g.qty / f.per) * 1000) / 1000;
                      return <tr key={g.id} className={`border-t border-[#F0E8D8] ${g.missing || need > g.available ? 'bg-[#FFF7ED]' : ''}`}><td className="px-3 py-2"><b className="font-mono">{g.code || '-'}</b><div className="text-xs text-charcoal/60">{g.name}</div></td><td className="px-3 py-2 text-right font-mono">{num(g.qty)} {g.unit}</td><td className="px-3 py-2 text-right font-mono font-bold">{num(need)} {g.unit}</td><td className="px-3 py-2 text-right font-mono">{num(g.available)} {g.unit}{g.missing ? <div className="text-[10px] font-bold text-[#8C3B2E]">NOT IN STOCKS</div> : need > g.available ? <div className="text-[10px] font-bold text-[#C2410C]">SHORT</div> : null}</td></tr>;
                    })}</tbody>
                  </table>
                </div>
                <p className="text-xs text-charcoal/60">In stock: <b>{num(medicine.currentStock)} {medicine.unit}</b> of the medicine. The components now in stock are enough for about <b>{num(f.canMake)} {medicine.unit}</b>.</p>
                <p className="text-xs text-charcoal/55">When this medicine is used on a formulation sheet, the medicine and every component go down by this formula. The doctor can change a component for one patient on the sheet; this formula stays the same.</p>
              </>
            )}
        </section>
      )}
    </div>
  );
}
