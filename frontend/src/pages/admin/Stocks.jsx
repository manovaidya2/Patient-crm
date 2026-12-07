import { useCallback, useEffect, useState } from 'react';
import useStaleState from '../../hooks/useStaleState.js';
import { AlertTriangle, Boxes, CheckCircle2, FlaskConical, History, Plus, Search, Trash2, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { ROLES, roleAllowed } from '../../constants/roles.js';
import api from '../../api/axios.js';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Modal from '../../components/ui/Modal.jsx';
import Drawer from '../../components/ui/Drawer.jsx';
import { Chip, FieldLabel, poInput } from '../../components/purchaseOrders/CreatePurchaseOrderModal.jsx';
import { PageHeader, StatRow, StatTile } from '../../components/ui/Layout.jsx';
import FormulaTab from '../../components/stocks/FormulaTab.jsx';

// A medicine and packing material keep the first six units; a component (raw material) can also be kept in the rest.
const UNITS = ['ml', 'g', 'tablet', 'spoon', 'drop', 'piece'];
const COMPONENT_UNITS = [...UNITS, 'kg', 'mg', 'litre', 'capsule', 'packet'];
const unitsFor = (kind) => (kind === 'component' ? COMPONENT_UNITS : UNITS);
const KINDS = [['medicine', 'Medicine'], ['component', 'Component'], ['packing', 'Packing material']];
// The tabs of the page. Each of the three stock tabs has its own list and its own ledger; Combined Formulation holds
// what a medicine is made of.
const TABS = [['component', 'Components'], ['medicine', 'Medicines'], ['formula', 'Combined Formulation'], ['packing', 'Packing']];
const TAB_ITEM = { component: 'component', medicine: 'medicine', packing: 'packing item' };
const TAB_HINT = {
  component: 'Raw material. A formula in Combined Formulation says how much of each a medicine takes.',
  medicine: 'What the doctor writes on a formulation sheet. One with a formula moves together with its components.',
  formula: 'What each medicine is made of. Set once; every sheet works it out from here.',
  packing: 'Bottles, boxes and pouches.',
};
const round3 = (v) => Math.round(Number(v) * 1000) / 1000;
const day = (v) => (v ? new Date(v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
const dateTime = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const num = (v) => (Number.isInteger(Number(v)) ? String(v) : String(Math.round(Number(v) * 1000) / 1000));
const ErrorText = ({ children }) => (children ? <p className="rounded-lg bg-[#8C3B2E]/8 px-3 py-2 text-sm text-[#8C3B2E]">{children}</p> : null);

function ItemModal({ open, onClose, onSaved, item, kind = 'medicine' }) {
  const blank = { code: '', name: '', nameHindi: '', kind, unit: 'g', openingStock: '', minLevel: '', batchNo: '', expiryDate: '', gramsPerSpoon: '', dropsPerMl: '', notes: '' };
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (open) { setError(''); setForm(item ? { ...blank, ...item, expiryDate: item.expiryDate ? item.expiryDate.slice(0, 10) : '', gramsPerSpoon: item.gramsPerSpoon ?? '', dropsPerMl: item.dropsPerMl ?? '' } : blank); } }, [open, item]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  // A unit only a component can have goes back to grams when the kind changes.
  const setKind = (next) => setForm((f) => ({ ...f, kind: next, unit: unitsFor(next).includes(f.unit) ? f.unit : 'g' }));
  // A medicine with a formula, or a component used in one, keeps its kind and unit (the formula counts in them).
  const locked = item?.formula ? `${item.code} has a formula: its kind stays Medicine until the formula is removed.` : item?.usedIn?.length ? `Used in the formula of ${item.usedIn.map((m) => m.code).join(', ')}: its kind and unit stay as they are.` : '';
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try { const { data } = item ? await api.patch(`/stocks/${item.id}`, form) : await api.post('/stocks', form); onSaved(data.item); }
    catch (err) { setError(err.response?.data?.message || 'Could not save'); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={() => !busy && onClose()} title={item ? `Edit ${item.code}` : `New ${TAB_ITEM[form.kind] || 'stock item'}`} className="max-w-xl">
      <form onSubmit={submit} className="space-y-3">
        <ErrorText>{error}</ErrorText>
        <div className="grid gap-3 sm:grid-cols-2">
          <FieldLabel label="Code" required><input className={poInput} required maxLength={40} disabled={busy} value={form.code} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="e.g. MEDHYA-GHRIT" /></FieldLabel>
          <FieldLabel label="Name" required><input className={poInput} required value={form.name} onChange={(e) => set('name', e.target.value)} /></FieldLabel>
          <FieldLabel label="Hindi name"><input className={poInput} value={form.nameHindi} onChange={(e) => set('nameHindi', e.target.value)} /></FieldLabel>
          <div><p className="mb-1 text-sm font-medium text-charcoal">Kind</p><div className="flex flex-wrap gap-1.5">{KINDS.map(([v, l]) => <Chip key={v} active={form.kind === v} disabled={busy || Boolean(locked)} onClick={() => setKind(v)}>{l}</Chip>)}</div>{locked && <p className="mt-1 text-xs text-charcoal/55">{locked}</p>}</div>
          <div><p className="mb-1 text-sm font-medium text-charcoal">Unit<span className="text-red-700"> *</span></p><div className="flex flex-wrap gap-1.5">{unitsFor(form.kind).map((u) => <Chip key={u} active={form.unit === u} disabled={busy || Boolean(item?.usedIn?.length)} onClick={() => set('unit', u)}>{u}</Chip>)}</div>{item && <p className="mt-1 text-xs text-charcoal/55">Current stock: {num(item.currentStock)} {form.unit}. Changing the unit keeps this quantity.</p>}</div>
          {!item && <FieldLabel label="Opening stock"><input className={poInput} inputMode="decimal" value={form.openingStock} onChange={(e) => set('openingStock', e.target.value)} /></FieldLabel>}
          <FieldLabel label="Minimum level (low-stock alert)"><input className={poInput} inputMode="decimal" value={form.minLevel} onChange={(e) => set('minLevel', e.target.value)} /></FieldLabel>
          <FieldLabel label="Batch no."><input className={poInput} value={form.batchNo} onChange={(e) => set('batchNo', e.target.value)} /></FieldLabel>
          <FieldLabel label="Expiry date"><input className={poInput} type="date" value={form.expiryDate} onChange={(e) => set('expiryDate', e.target.value)} /></FieldLabel>
          <FieldLabel label="Grams per spoon (if stocked in g, dosed in spoons)"><input className={poInput} inputMode="decimal" value={form.gramsPerSpoon} onChange={(e) => set('gramsPerSpoon', e.target.value)} /></FieldLabel>
          <FieldLabel label="Drops per ml (if stocked in ml, dosed in drops)"><input className={poInput} inputMode="decimal" value={form.dropsPerMl} onChange={(e) => set('dropsPerMl', e.target.value)} /></FieldLabel>
          <FieldLabel label="Notes" className="sm:col-span-2"><input className={poInput} value={form.notes} onChange={(e) => set('notes', e.target.value)} /></FieldLabel>
          {item && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.isActive !== false} onChange={(e) => set('isActive', e.target.checked)} />Active item</label>}
        </div>
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save'}</Button></div>
      </form>
    </Modal>
  );
}

function MoveModal({ open, onClose, onSaved, item }) {
  const [form, setForm] = useState({ type: 'add', quantity: '', batchNo: '', expiryDate: '', note: '', withComponents: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (open) { setForm({ type: 'add', quantity: '', batchNo: item?.batchNo || '', expiryDate: '', note: '', withComponents: true }); setError(''); } }, [open, item]);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try { const { data } = await api.post(`/stocks/${item.id}/transactions`, form); onSaved(data); }
    catch (err) { setError(err.response?.data?.message || 'Could not save'); } finally { setBusy(false); }
  };
  if (!item) return null;
  // A medicine with a formula takes its components with it (received: both go up; reduced: both go down).
  const formula = form.type !== 'adjust' ? item.formula : null;
  const quantity = Number(form.quantity) > 0 ? Number(form.quantity) : 0;
  const down = form.type === 'consume';
  const parts = formula ? formula.ingredients.map((g) => ({ ...g, amount: round3(quantity * g.qty / formula.per) })) : [];
  const short = down && form.withComponents ? parts.filter((p) => p.amount > p.available) : [];
  const noteNeeded = form.type === 'adjust' || down;
  return (
    <Modal open={open} onClose={() => !busy && onClose()} title={`${item.name} · ${num(item.currentStock)} ${item.unit} in stock`} className="max-w-md">
      <form onSubmit={submit} className="space-y-3">
        <ErrorText>{error}</ErrorText>
        <div className="flex flex-wrap gap-1.5">{[['add', 'Stock received'], ['return', 'Returned from job'], ['consume', 'Stock reduced'], ['adjust', 'Physical count correction']].map(([v, l]) => <Chip key={v} active={form.type === v} onClick={() => setForm((f) => ({ ...f, type: v }))}>{l}</Chip>)}</div>
        <FieldLabel label={form.type === 'adjust' ? `Counted stock (${item.unit})` : `Quantity (${item.unit})`} required><input className={poInput} required inputMode="decimal" value={form.quantity} onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))} /></FieldLabel>
        {form.type === 'add' && <div className="grid gap-3 sm:grid-cols-2"><FieldLabel label="Batch no."><input className={poInput} value={form.batchNo} onChange={(e) => setForm((f) => ({ ...f, batchNo: e.target.value }))} /></FieldLabel><FieldLabel label="Expiry date"><input className={poInput} type="date" value={form.expiryDate} onChange={(e) => setForm((f) => ({ ...f, expiryDate: e.target.value }))} /></FieldLabel></div>}
        <FieldLabel label="Note" required={noteNeeded}><input className={poInput} required={noteNeeded} value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} placeholder={form.type === 'adjust' ? 'Why the count differs' : down ? 'Why it is reduced (used, damaged ...)' : 'Supplier / invoice'} /></FieldLabel>
        {formula && (
          <div className="space-y-2 rounded-lg border border-cardline bg-[#FBF7ED] p-3">
            <label className="flex items-start gap-2 text-sm font-semibold text-charcoal"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-sage" checked={form.withComponents} onChange={(e) => setForm((f) => ({ ...f, withComponents: e.target.checked }))} />{down ? 'Also reduce' : 'Also add'} its {parts.length} components by the formula</label>
            {form.withComponents ? (
              <table className="w-full text-xs"><tbody>{parts.map((p) => <tr key={p.id} className="border-t border-cardline"><td className="py-1 pr-2"><b className="font-mono">{p.code}</b> <span className="text-charcoal/60">{p.name}</span></td><td className={`py-1 text-right font-mono font-bold ${down ? 'text-[#8C3B2E]' : 'text-emerald-700'}`}>{down ? '−' : '+'}{num(p.amount)} {p.unit}</td><td className={`py-1 pl-2 text-right font-mono ${down && p.amount > p.available ? 'font-bold text-[#8C3B2E]' : 'text-charcoal/55'}`}>{num(p.available)} in stock</td></tr>)}</tbody></table>
            ) : <p className="text-xs text-charcoal/60">Only {item.code} changes; its components stay as they are.</p>}
            {short.length > 0 && <p className="text-xs font-semibold text-[#8C3B2E]">Not enough of {short.map((p) => p.code).join(', ')}: nothing will be reduced.</p>}
          </div>
        )}
        {form.type === 'adjust' && item.formula && <p className="text-xs text-charcoal/55">A count correction changes only {item.code}; its components are corrected on their own.</p>}
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy || short.length > 0}>{busy ? 'Saving...' : 'Save'}</Button></div>
      </form>
    </Modal>
  );
}

// Bottles: for a bottled medicine, how many 100 ml bottles its stock fills and how many it used; for BT-100, the use per medicine.
function BottleCell({ b }) {
  if (!b) return <span className="text-charcoal/35">-</span>;
  if (b.byMedicine) return (
    <div className="space-y-0.5">
      <p><b>{num(b.usedTotal)}</b> used{b.usedMonth ? <span className="text-charcoal/55"> · {num(b.usedMonth)} this month</span> : ''}</p>
      {b.byMedicine.length > 0 && <p className="text-charcoal/65">{b.byMedicine.map((m) => `${m.name} ${num(m.total)}`).join(' · ')}</p>}
      <p className={b.neededForStock > 0 ? 'text-charcoal/55' : 'hidden'}>Medicine in stock fills {num(b.neededForStock)} bottles</p>
    </div>
  );
  return (
    <div className="space-y-0.5">
      <p><b>≈ {num(b.inStock)}</b> bottles in stock <span className="text-charcoal/55">({b.size} ml each)</span></p>
      <p className="text-charcoal/65"><b className="text-charcoal">{num(b.usedTotal)}</b> {b.bottleCode} used{b.usedMonth ? ` · ${num(b.usedMonth)} this month` : ''}</p>
    </div>
  );
}

export default function Stocks() {
  const [items, setItems] = useStaleState('stocks', null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('medicine');
  const [canEditFormula, setCanEditFormula] = useState(false);
  const [editing, setEditing] = useState(null);
  const [itemOpen, setItemOpen] = useState(false);
  const [moving, setMoving] = useState(null);
  // Whose ledger is open: one item, or a whole tab ({ kind }).
  const [ledgerOf, setLedgerOf] = useState(null);
  const [ledger, setLedger] = useState(null);
  const { user } = useAuth();
  // Admin / Manager / Doctor delete an item: it leaves this list, its ledger stays.
  const canDelete = roleAllowed([ROLES.ADMIN, ROLES.DOCTOR], user);
  const load = useCallback(async () => {
    try { const { data } = await api.get('/stocks', { skipCache: true }); setItems(data.items); setCanEditFormula(Boolean(data.canEditFormula)); setError(''); }
    catch (err) { setError(err.response?.data?.message || 'Could not load stocks'); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  const remove = async (item) => {
    if (!window.confirm(`Delete ${item.code} - ${item.name} from Stocks? Its ledger and old records are kept.`)) return;
    try { await api.delete(`/stocks/${item.id}`); setError(''); load(); }
    catch (err) { setError(err.response?.data?.message || 'Could not delete the item'); }
  };
  useEffect(() => {
    if (!ledgerOf) return;
    setLedger(null);
    api.get('/stocks/ledger', { params: ledgerOf.kind ? { kind: ledgerOf.kind, limit: 300 } : { item: ledgerOf.id }, skipCache: true }).then(({ data }) => setLedger(data.rows)).catch(() => setLedger([]));
  }, [ledgerOf]);
  // A movement of a formula medicine changes its components too, so the whole list is read again.
  const saved = () => { setItemOpen(false); setMoving(null); setEditing(null); load(); };
  // What the last stock entry changed: the item and, for a medicine with a formula, each of its components. Shown as
  // a message and as a mark on those rows, so a change in another tab is not missed.
  const [lastMove, setLastMove] = useState(null);
  const moved = (data) => {
    const tx = data.transaction || {};
    setLastMove({
      item: { code: data.item.code, name: data.item.name, unit: data.item.unit, delta: Number(tx.delta) || 0, now: data.item.currentStock },
      components: (data.components || []).map((c) => ({ code: c.code, name: c.name, unit: c.unit, delta: (Number(tx.delta) < 0 ? -1 : 1) * Number(c.quantity), now: c.currentStock })),
    });
    saved();
  };
  const recent = new Map(lastMove ? [lastMove.item, ...lastMove.components].map((m) => [m.code, m]) : []);
  const signed = (m) => `${m.delta > 0 ? '+' : '−'}${num(Math.abs(m.delta))} ${m.unit}`;
  const all = items || [];
  const kind = tab === 'formula' ? 'medicine' : tab;
  const q = query.trim().toLowerCase();
  const inTab = all.filter((i) => i.kind === kind);
  const rows = inTab.filter((i) => !q || [i.code, i.name, i.nameHindi].some((v) => String(v || '').toLowerCase().includes(q)));
  const low = inTab.filter((i) => i.low).length;
  const expired = inTab.filter((i) => i.expired).length;
  const count = (key) => (items === null ? '...' : key === 'formula' ? all.filter((i) => i.formula).length : all.filter((i) => i.kind === key).length);
  const nameOf = new Map(all.map((i) => [i.id, i.name]));
  const columns = tab === 'medicine' ? 8 : 6;

  return (
    <div className="space-y-4">
      <PageHeader icon={Boxes} title="Stocks" subtitle="Components, medicines and packing material the Medicine Department draws from. Preparation of a medicine job reduces these automatically."
        actions={<><Button variant="outline" onClick={() => setLedgerOf({ kind })}><History size={15} />{TABS.find(([k]) => k === kind)[1]} ledger</Button>{tab !== 'formula' && <Button onClick={() => { setEditing(null); setItemOpen(true); }}><Plus size={15} />New {TAB_ITEM[tab]}</Button>}</>} />
      <StatRow min={150}>
        {TABS.map(([key, label]) => <StatTile key={key} label={label} value={count(key)} hint={key === 'formula' ? 'medicines with a formula' : undefined} onClick={() => setTab(key)} active={tab === key} />)}
      </StatRow>
      <p className="text-sm text-charcoal/65">{TAB_HINT[tab]}</p>
      {tab !== 'formula' && low > 0 && <p className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900"><AlertTriangle size={15} />{low} item(s) at or below the minimum level{expired ? `, ${expired} expired` : ''}.</p>}
      <ErrorText>{error}</ErrorText>
      {lastMove && (
        <div role="status" className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{lastMove.item.name} ({lastMove.item.code}): {signed(lastMove.item)}, now {num(lastMove.item.now)} {lastMove.item.unit}.</p>
            {lastMove.components.length > 0 && (
              <>
                <p className="mt-1">Its {lastMove.components.length} components moved with it by the formula:</p>
                <ul className="mt-0.5 space-y-0.5">{lastMove.components.map((c) => <li key={c.code}><b className="font-mono">{c.code}</b> {c.name !== c.code ? `${c.name} ` : ''}<b>{signed(c)}</b>, now {num(c.now)} {c.unit}</li>)}</ul>
                {tab !== 'component' && <button type="button" className="mt-1 font-semibold underline" onClick={() => { setQuery(''); setTab('component'); }}>See them in Components</button>}
              </>
            )}
          </div>
          <button type="button" aria-label="Close this message" className="rounded p-1 hover:bg-emerald-100" onClick={() => setLastMove(null)}><X size={14} /></button>
        </div>
      )}
      <div className="relative min-w-0 sm:max-w-xs"><Search size={16} className="absolute left-3 top-2.5 text-charcoal/45" /><input className={`${poInput} !pl-9`} placeholder="Code or name" aria-label="Search by code or name" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
      {tab === 'formula' ? (items === null ? <p className="p-6 text-center text-sm text-charcoal/55">Loading...</p> : <FormulaTab items={all} query={query} canEdit={canEditFormula} onChanged={load} />) : (
        <div className="overflow-x-auto rounded-[14px] border border-[#E8DFCB] bg-white">
          <table className="w-full text-sm"><thead className="bg-[#FBF7ED] text-[10.5px] font-bold uppercase tracking-wide text-charcoal/60"><tr><th className="px-3 py-2 text-left">Item</th><th className="px-3 py-2 text-right">In stock</th><th className="px-3 py-2 text-right">Min</th>{tab === 'medicine' && <th className="px-3 py-2 text-left">Formula</th>}{tab === 'component' && <th className="px-3 py-2 text-left">Used in</th>}{tab !== 'component' && <th className="px-3 py-2 text-left">Bottles</th>}<th className="px-3 py-2 text-left">Batch / expiry</th>{tab === 'medicine' && <th className="px-3 py-2 text-left">Conversion</th>}<th className="px-3 py-2" /></tr></thead>
            <tbody>
              {items === null ? <tr><td colSpan={columns} className="p-6 text-center text-charcoal/55">Loading...</td></tr>
                : !rows.length ? <tr><td colSpan={columns} className="p-6 text-center text-charcoal/55">{inTab.length ? 'Nothing matches the search.' : `No ${TAB_ITEM[tab]}s yet. Use "New ${TAB_ITEM[tab]}" to add the first one.`}</td></tr>
                  : rows.map((i) => (
                    <tr key={i.id} className={`border-t border-[#F0E8D8] ${recent.has(i.code) ? 'bg-emerald-50/70' : i.low ? 'bg-[#FFF7ED]' : ''}`}>
                      <td className="px-3 py-2"><b className="font-mono">{i.code}</b><div className="text-xs text-charcoal/60">{i.name}{i.nameHindi ? ` · ${i.nameHindi}` : ''}</div></td>
                      <td className="px-3 py-2 text-right"><span className="font-mono font-bold">{num(i.currentStock)} {i.unit}</span>{i.low && <div className="text-[10px] font-bold text-[#C2410C]">LOW</div>}{recent.has(i.code) && <div className={`text-[11px] font-bold ${recent.get(i.code).delta < 0 ? 'text-[#8C3B2E]' : 'text-emerald-700'}`}>{signed(recent.get(i.code))} just now</div>}<div className="ml-auto mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-[#EFE3CF]" title="Stock against twice the minimum level"><div className={`h-full rounded-full ${i.low ? 'bg-[#F97316]' : 'bg-[#2F8F5B]'}`} style={{ width: `${Math.max(4, Math.min(100, Number(i.minLevel) > 0 ? (Number(i.currentStock) / (Number(i.minLevel) * 2)) * 100 : 100))}%` }} /></div></td>
                      <td className="px-3 py-2 text-right font-mono text-charcoal/60">{num(i.minLevel)}</td>
                      {tab === 'medicine' && <td className="px-3 py-2 text-xs">{i.formula ? <button type="button" className="text-left" onClick={() => { setQuery(i.code); setTab('formula'); }}><Badge tone="teal"><FlaskConical size={11} />{i.formula.ingredients.length} components</Badge><span className="mt-0.5 block text-charcoal/60">components enough for {num(i.formula.canMake)} {i.unit}</span></button> : <span className="text-charcoal/45">On its own</span>}</td>}
                      {tab === 'component' && <td className="px-3 py-2 text-xs text-charcoal/70">{i.usedIn?.length ? i.usedIn.map((m) => nameOf.get(m.id) || m.code).join(', ') : <span className="text-charcoal/35">-</span>}</td>}
                      {tab !== 'component' && <td className="px-3 py-2 text-xs"><BottleCell b={i.bottles} /></td>}
                      <td className="px-3 py-2 text-xs">{i.batchNo || '-'}{i.expiryDate ? <div className={i.expired ? 'font-semibold text-[#8C3B2E]' : ''}>{day(i.expiryDate)}{i.expired ? ' (expired)' : ''}</div> : null}</td>
                      {tab === 'medicine' && <td className="px-3 py-2 text-xs text-charcoal/60">{i.gramsPerSpoon ? `${i.gramsPerSpoon} g/spoon` : ''}{i.dropsPerMl ? `${i.dropsPerMl} drops/ml` : ''}{!i.gramsPerSpoon && !i.dropsPerMl && (i.unit === 'g' || i.unit === 'ml') && ['SHIVA-LEH', 'BUDDHI-GHRIT'].includes(i.code) ? <span className="text-amber-800">pending</span> : ''}</td>}
                      <td className="px-3 py-2"><div className="flex justify-end gap-1"><Button size="sm" onClick={() => setMoving(i)}><Plus size={13} />Stock</Button><Button size="sm" variant="outline" onClick={() => { setEditing(i); setItemOpen(true); }}>Edit</Button><Button size="sm" variant="ghost" aria-label={`Ledger of ${i.code}`} title="Ledger" onClick={() => setLedgerOf(i)}><History size={13} /></Button>{canDelete && <Button size="sm" variant="ghost" aria-label={`Delete ${i.code}`} title="Delete" onClick={() => remove(i)}><Trash2 size={13} className="text-[#8C3B2E]" /></Button>}</div></td>
                    </tr>
                  ))}
            </tbody></table>
        </div>
      )}
      <ItemModal open={itemOpen} item={editing} kind={kind} onClose={() => setItemOpen(false)} onSaved={saved} />
      <MoveModal open={Boolean(moving)} item={moving} onClose={() => setMoving(null)} onSaved={moved} />
      <Drawer open={Boolean(ledgerOf)} onClose={() => setLedgerOf(null)} title={ledgerOf?.kind ? `${TABS.find(([k]) => k === ledgerOf.kind)[1]} ledger` : `Ledger · ${ledgerOf?.code || ''}`}>
        {ledger === null ? <p className="py-6 text-center text-sm text-charcoal/55">Loading...</p> : !ledger.length ? <p className="py-6 text-center text-sm text-charcoal/55">No movements yet.</p> : (
          <ul className="divide-y divide-cardline">{ledger.map((t) => <li key={t.id} className="py-2 text-sm"><div className="flex items-center justify-between gap-2"><span><b className="font-mono">{t.code}</b> <Badge tone={t.type === 'consume' ? 'amber' : t.type === 'add' ? 'teal' : 'inactive'}>{t.type}</Badge></span><span className={`font-mono font-bold ${t.delta < 0 ? 'text-[#8C3B2E]' : 'text-emerald-700'}`}>{t.delta > 0 ? '+' : ''}{num(t.delta)}</span></div>{t.via && <p className="text-xs font-semibold text-sage">with {t.via}</p>}<p className="text-xs text-charcoal/55">{num(t.before)} → {num(t.after)} · {dateTime(t.at)} · {t.byName}{t.ref ? ` · ${t.ref}` : ''}{t.note ? ` · ${t.note}` : ''}</p></li>)}</ul>
        )}
      </Drawer>
    </div>
  );
}
