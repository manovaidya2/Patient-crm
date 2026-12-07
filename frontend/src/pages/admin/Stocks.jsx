import { useCallback, useEffect, useState } from 'react';
import useStaleState from '../../hooks/useStaleState.js';
import { AlertTriangle, Boxes, CalendarX, CheckCircle2, FlaskConical, History, Leaf, Package, Pill, Plus, Search, Trash2, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { ROLES, roleAllowed } from '../../constants/roles.js';
import api from '../../api/axios.js';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Modal from '../../components/ui/Modal.jsx';
import Drawer from '../../components/ui/Drawer.jsx';
import { Chip, FieldLabel, poInput } from '../../components/purchaseOrders/CreatePurchaseOrderModal.jsx';
import { PageHeader } from '../../components/ui/Layout.jsx';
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
const TAB_ICON = { component: Leaf, medicine: Pill, formula: FlaskConical, packing: Package };
const KIND_LABEL = { component: 'Component', medicine: 'Medicine', packing: 'Packing' };
const KIND_ORDER = { component: 0, medicine: 1, packing: 2 };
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

// One tab of the page as a card: what it holds, how many, and what needs a look.
function TabCard({ icon: Icon, label, value, sub, alert = false, active, onClick }) {
  return (
    <button type="button" role="tab" aria-selected={active} onClick={onClick}
      className={`flex min-w-0 items-center gap-3 rounded-[14px] border bg-white px-3.5 py-3 text-left transition-colors ${active ? 'border-sage shadow-[0_0_0_1px_#657B6C]' : 'border-[#E8DFCB] hover:border-sage/60'}`}>
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${active ? 'bg-sage text-white' : 'bg-[#E9EFE9] text-sage'}`}><Icon size={19} /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[10.5px] font-bold uppercase tracking-wide text-charcoal/55">{label}</span>
        <span className="flex items-baseline gap-2"><span className="font-display text-[22px] font-extrabold leading-tight text-charcoal">{value}</span><span className={`min-w-0 truncate text-[11.5px] ${alert ? 'font-bold text-[#C2410C]' : 'text-charcoal/55'}`}>{sub}</span></span>
      </span>
    </button>
  );
}

export default function Stocks() {
  const [items, setItems] = useStaleState('stocks', null);
  const [error, setError] = useState('');
  // The search looks through every tab at once (components, medicines and packing together).
  const [query, setQuery] = useState('');
  // 'low' / 'expired': only those items, again from every tab.
  const [only, setOnly] = useState('');
  const [tab, setTab] = useState('medicine');
  // The medicine to open in Combined Formulation (from its row or from a component's "used in").
  const [formulaFocus, setFormulaFocus] = useState('');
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
  // Searching or filtering shows the matches of every tab in one list; otherwise the open tab's own list.
  const everywhere = Boolean(q) || Boolean(only);
  const matches = (i) => (!q || [i.code, i.name, i.nameHindi, ...(i.codeAliases || [])].some((v) => String(v || '').toLowerCase().includes(q))) && (!only || (only === 'low' ? i.low : i.expired));
  const inTab = all.filter((i) => i.kind === kind);
  const rows = everywhere ? all.filter(matches).sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || String(a.name).localeCompare(String(b.name))) : inTab;
  const ofKind = (key) => all.filter((i) => i.kind === key);
  const lowIn = (key) => ofKind(key).filter((i) => i.low).length;
  const lowAll = all.filter((i) => i.low).length;
  const expiredAll = all.filter((i) => i.expired).length;
  const withFormula = all.filter((i) => i.formula).length;
  const loading = items === null;
  const openTab = (key) => { setTab(key); setQuery(''); setOnly(''); };
  const openFormula = (id) => { setFormulaFocus(id); openTab('formula'); };
  const tabCards = [
    { key: 'component', label: 'Components', value: ofKind('component').length, sub: lowIn('component') ? `${lowIn('component')} low` : 'raw material', alert: lowIn('component') > 0 },
    { key: 'medicine', label: 'Medicines', value: ofKind('medicine').length, sub: lowIn('medicine') ? `${lowIn('medicine')} low` : `${withFormula} with a formula`, alert: lowIn('medicine') > 0 },
    { key: 'formula', label: 'Combined Formulation', value: withFormula, sub: 'medicines with a formula' },
    { key: 'packing', label: 'Packing', value: ofKind('packing').length, sub: lowIn('packing') ? `${lowIn('packing')} low` : 'bottles, boxes, pouches', alert: lowIn('packing') > 0 },
  ];

  return (
    <div className="space-y-4">
      <PageHeader icon={Boxes} title="Stocks" subtitle="Components, medicines and packing material the Medicine Department draws from. Preparation of a medicine job reduces these automatically."
        actions={<><Button variant="outline" onClick={() => setLedgerOf({ kind })}><History size={15} />{TABS.find(([k]) => k === kind)[1]} ledger</Button>{tab !== 'formula' && <Button onClick={() => { setEditing(null); setItemOpen(true); }}><Plus size={15} />New {TAB_ITEM[tab]}</Button>}</>} />

      {/* One search for the whole page, and the two things that need attention. */}
      <section className="flex flex-wrap items-center gap-2.5 rounded-[14px] border border-[#E8DFCB] bg-white p-2.5">
        <div className="relative min-w-[220px] flex-1">
          <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-charcoal/45" />
          <input className={`${poInput} !h-11 !rounded-xl !pl-10 !pr-10 !text-[14px]`} placeholder="Search every component, medicine and packing item by name or code" aria-label="Search all stock items by name or code" value={query} onChange={(e) => setQuery(e.target.value)} />
          {query && <button type="button" aria-label="Clear the search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-charcoal/50 hover:bg-[#F3EEE2] hover:text-charcoal" onClick={() => setQuery('')}><X size={15} /></button>}
        </div>
        <button type="button" aria-pressed={only === 'low'} disabled={!lowAll} onClick={() => setOnly((v) => (v === 'low' ? '' : 'low'))}
          className={`inline-flex h-11 items-center gap-2 rounded-xl border px-3.5 text-sm font-semibold transition-colors disabled:cursor-default ${only === 'low' ? 'border-[#F97316] bg-[#F97316] text-white' : lowAll ? 'border-[#FDBA74] bg-[#FFF7ED] text-[#9A3412] hover:bg-[#FFEDD5]' : 'border-[#E8DFCB] bg-white text-charcoal/45'}`}>
          <AlertTriangle size={15} />Low stock<span className={`rounded-full px-1.5 text-[11px] font-bold ${only === 'low' ? 'bg-white/25' : 'bg-white'}`}>{loading ? '-' : lowAll}</span>
        </button>
        <button type="button" aria-pressed={only === 'expired'} disabled={!expiredAll} onClick={() => setOnly((v) => (v === 'expired' ? '' : 'expired'))}
          className={`inline-flex h-11 items-center gap-2 rounded-xl border px-3.5 text-sm font-semibold transition-colors disabled:cursor-default ${only === 'expired' ? 'border-[#8C3B2E] bg-[#8C3B2E] text-white' : expiredAll ? 'border-[#8C3B2E]/30 bg-[#8C3B2E]/8 text-[#8C3B2E] hover:bg-[#8C3B2E]/15' : 'border-[#E8DFCB] bg-white text-charcoal/45'}`}>
          <CalendarX size={15} />Expired<span className={`rounded-full px-1.5 text-[11px] font-bold ${only === 'expired' ? 'bg-white/25' : 'bg-white'}`}>{loading ? '-' : expiredAll}</span>
        </button>
      </section>

      <div role="tablist" aria-label="Stock tabs" className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
        {tabCards.map((t) => <TabCard key={t.key} icon={TAB_ICON[t.key]} label={t.label} value={loading ? '...' : t.value} sub={t.sub} alert={t.alert} active={!everywhere && tab === t.key} onClick={() => openTab(t.key)} />)}
      </div>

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
                {(everywhere || tab !== 'component') && <button type="button" className="mt-1 font-semibold underline" onClick={() => openTab('component')}>See them in Components</button>}
              </>
            )}
          </div>
          <button type="button" aria-label="Close this message" className="rounded p-1 hover:bg-emerald-100" onClick={() => setLastMove(null)}><X size={14} /></button>
        </div>
      )}

      {everywhere ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-1">
          <p className="text-sm font-bold text-charcoal">{rows.length} {rows.length === 1 ? 'item' : 'items'} in all tabs{q ? <> for "<span className="font-mono">{query.trim()}</span>"</> : ''}{only ? ` · ${only === 'low' ? 'low stock' : 'expired'} only` : ''}</p>
          <p className="text-xs text-charcoal/60">{['component', 'medicine', 'packing'].map((key) => `${KIND_LABEL[key]} ${rows.filter((i) => i.kind === key).length}`).join(' · ')}</p>
          <button type="button" className="ml-auto text-sm font-semibold text-sage underline" onClick={() => { setQuery(''); setOnly(''); }}>Clear and go back to {TABS.find(([k]) => k === tab)[1]}</button>
        </div>
      ) : <p className="px-1 text-sm text-charcoal/65">{TAB_HINT[tab]}</p>}

      {tab === 'formula' && !everywhere ? (loading ? <p className="p-6 text-center text-sm text-charcoal/55">Loading...</p> : <FormulaTab items={all} focusId={formulaFocus} canEdit={canEditFormula} onChanged={load} />) : (
        <div className="overflow-x-auto rounded-[14px] border border-[#E8DFCB] bg-white">
          <table className="w-full text-sm">
            <thead className="bg-[#FBF7ED] text-[10.5px] font-bold uppercase tracking-wide text-charcoal/60"><tr><th className="px-4 py-2.5 text-left">Item</th><th className="px-3 py-2.5 text-right">In stock</th><th className="px-3 py-2.5 text-left">Status</th><th className="px-3 py-2.5 text-left">{everywhere ? 'Details' : tab === 'component' ? 'Used in' : tab === 'medicine' ? 'Formula & bottles' : 'Bottles'}</th><th className="px-3 py-2.5 text-left">Batch / expiry</th><th className="px-4 py-2.5" /></tr></thead>
            <tbody>
              {loading ? <tr><td colSpan={6} className="p-8 text-center text-charcoal/55">Loading...</td></tr>
                : !rows.length ? <tr><td colSpan={6} className="p-8 text-center text-charcoal/55">{everywhere ? 'Nothing in any tab matches. Check the spelling, or search by the code.' : `No ${TAB_ITEM[tab]}s yet. Use "New ${TAB_ITEM[tab]}" to add the first one.`}</td></tr>
                  : rows.map((i) => {
                    const mark = recent.get(i.code);
                    const bar = Math.max(4, Math.min(100, Number(i.minLevel) > 0 ? (Number(i.currentStock) / (Number(i.minLevel) * 2)) * 100 : 100));
                    return (
                      <tr key={i.id} className={`border-t border-[#F0E8D8] align-top transition-colors hover:bg-[#FBF7ED]/70 ${mark ? 'bg-emerald-50/70' : ''}`}>
                        <td className="px-4 py-3">
                          <b className="text-[13.5px] text-charcoal">{i.name}</b>{i.nameHindi ? <span className="text-charcoal/60"> · {i.nameHindi}</span> : null}
                          <span className="mt-0.5 flex flex-wrap items-center gap-1.5"><span className="font-mono text-[11px] text-charcoal/55">{i.code}</span>{everywhere && <span className="rounded bg-[#F3EEE2] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-charcoal/60">{KIND_LABEL[i.kind]}</span>}</span>
                        </td>
                        <td className="px-3 py-3 text-right">
                          <span className="whitespace-nowrap font-mono text-[14px] font-bold text-charcoal">{num(i.currentStock)} <span className="text-[12px] font-semibold text-charcoal/60">{i.unit}</span></span>
                          <div className="ml-auto mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-[#EFE3CF]" title="Stock against twice the minimum level"><div className={`h-full rounded-full ${i.low ? 'bg-[#F97316]' : 'bg-[#2F8F5B]'}`} style={{ width: `${bar}%` }} /></div>
                          <span className="mt-0.5 block text-[11px] text-charcoal/50">min {num(i.minLevel)}</span>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-col items-start gap-1">
                            {i.expired ? <Badge tone="danger">Expired</Badge> : i.low ? <Badge tone="orange">Low</Badge> : <Badge tone="green">OK</Badge>}
                            {mark && <span className={`text-[11px] font-bold ${mark.delta < 0 ? 'text-[#8C3B2E]' : 'text-emerald-700'}`}>{signed(mark)} just now</span>}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-xs">
                          {i.kind === 'component' && (i.usedIn?.length
                            ? <div className="flex flex-wrap gap-1">{i.usedIn.map((m) => <button key={m.id} type="button" title={`Open the formula of ${m.name}`} onClick={() => openFormula(m.id)} className="inline-flex items-center gap-1 rounded-full bg-[#E9EFE9] px-2 py-0.5 text-[11px] font-bold text-sage hover:bg-sage/25"><FlaskConical size={11} />{m.name}</button>)}</div>
                            : <span className="text-charcoal/45">Not in any formula</span>)}
                          {i.kind === 'medicine' && (
                            <div className="space-y-1">
                              {i.formula
                                ? <button type="button" className="text-left" title="Open its formula" onClick={() => openFormula(i.id)}><Badge tone="teal"><FlaskConical size={11} />{i.formula.ingredients.length} components</Badge><span className="mt-0.5 block text-charcoal/60">components enough for {num(i.formula.canMake)} {i.unit}</span></button>
                                : <span className="text-charcoal/45">On its own (no formula)</span>}
                              {i.bottles && <div className="text-charcoal/75"><BottleCell b={i.bottles} /></div>}
                              {(i.gramsPerSpoon || i.dropsPerMl) && <p className="text-charcoal/60">{i.gramsPerSpoon ? `${i.gramsPerSpoon} g per spoon` : ''}{i.gramsPerSpoon && i.dropsPerMl ? ' · ' : ''}{i.dropsPerMl ? `${i.dropsPerMl} drops per ml` : ''}</p>}
                              {!i.gramsPerSpoon && !i.dropsPerMl && (i.unit === 'g' || i.unit === 'ml') && ['SHIVA-LEH', 'BUDDHI-GHRIT'].includes(i.code) && <p className="text-amber-800">conversion pending</p>}
                            </div>
                          )}
                          {i.kind === 'packing' && <BottleCell b={i.bottles} />}
                        </td>
                        <td className="px-3 py-3 text-xs">{i.batchNo || <span className="text-charcoal/35">-</span>}{i.expiryDate ? <div className={i.expired ? 'font-semibold text-[#8C3B2E]' : 'text-charcoal/60'}>{day(i.expiryDate)}{i.expired ? ' (expired)' : ''}</div> : null}</td>
                        <td className="px-4 py-3"><div className="flex justify-end gap-1"><Button size="sm" onClick={() => setMoving(i)}><Plus size={13} />Stock</Button><Button size="sm" variant="outline" onClick={() => { setEditing(i); setItemOpen(true); }}>Edit</Button><Button size="sm" variant="ghost" aria-label={`Ledger of ${i.code}`} title="Ledger" onClick={() => setLedgerOf(i)}><History size={13} /></Button>{canDelete && <Button size="sm" variant="ghost" aria-label={`Delete ${i.code}`} title="Delete" onClick={() => remove(i)}><Trash2 size={13} className="text-[#8C3B2E]" /></Button>}</div></td>
                      </tr>
                    );
                  })}
            </tbody>
          </table>
        </div>
      )}
      <ItemModal open={itemOpen} item={editing} kind={editing?.kind || kind} onClose={() => setItemOpen(false)} onSaved={saved} />
      <MoveModal open={Boolean(moving)} item={moving} onClose={() => setMoving(null)} onSaved={moved} />
      <Drawer open={Boolean(ledgerOf)} onClose={() => setLedgerOf(null)} title={ledgerOf?.kind ? `${TABS.find(([k]) => k === ledgerOf.kind)[1]} ledger` : `Ledger · ${ledgerOf?.code || ''}`}>
        {ledger === null ? <p className="py-6 text-center text-sm text-charcoal/55">Loading...</p> : !ledger.length ? <p className="py-6 text-center text-sm text-charcoal/55">No movements yet.</p> : (
          <ul className="divide-y divide-cardline">{ledger.map((t) => <li key={t.id} className="py-2 text-sm"><div className="flex items-center justify-between gap-2"><span><b className="font-mono">{t.code}</b> <Badge tone={t.type === 'consume' ? 'amber' : t.type === 'add' ? 'teal' : 'inactive'}>{t.type}</Badge></span><span className={`font-mono font-bold ${t.delta < 0 ? 'text-[#8C3B2E]' : 'text-emerald-700'}`}>{t.delta > 0 ? '+' : ''}{num(t.delta)}</span></div>{t.via && <p className="text-xs font-semibold text-sage">with {t.via}</p>}<p className="text-xs text-charcoal/55">{num(t.before)} → {num(t.after)} · {dateTime(t.at)} · {t.byName}{t.ref ? ` · ${t.ref}` : ''}{t.note ? ` · ${t.note}` : ''}</p></li>)}</ul>
        )}
      </Drawer>
    </div>
  );
}
