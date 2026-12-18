import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, FlaskConical, History, Minus, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import api from '../../api/axios.js';
import Button from '../ui/Button.jsx';
import Badge from '../ui/Badge.jsx';
import Modal from '../ui/Modal.jsx';
import { Chip, FieldLabel, poInput } from '../purchaseOrders/CreatePurchaseOrderModal.jsx';

// The units a formulation can be made in (any of them, as the doctor chooses).
export const FORMULATION_UNITS = ['ml', 'litre', 'g', 'kg', 'mg', 'tablet', 'capsule', 'spoon', 'drop', 'piece', 'packet'];
const num = (v) => (Number.isInteger(Number(v)) ? String(v) : String(Math.round(Number(v) * 1000) / 1000));
const round3 = (v) => Math.round(Number(v) * 1000) / 1000;
const day = (v) => (v ? new Date(v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
const ErrorText = ({ children }) => (children ? <p role="alert" className="rounded-lg bg-[#8C3B2E]/8 px-3 py-2 text-sm text-[#8C3B2E]">{children}</p> : null);
// What an amount box keeps of what is typed: digits and one dot (it is typed, never stepped with arrows).
const decimal = (v) => String(v).replace(/,/g, '.').replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1');
const matchesText = (i, terms) => terms.every((t) => `${i.code} ${i.name} ${i.nameHindi || ''}`.toLowerCase().includes(t));

// Picks one component from the Components list, searched by name or code.
function ComponentPicker({ label, options, picked, onPick }) {
  const id = useId();
  const input = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = open ? options.filter((o) => matchesText(o, terms)).slice(0, 60) : [];
  const close = () => { setOpen(false); setActiveIndex(-1); setQuery(''); };
  const pick = (o) => { onPick(o); close(); };
  const onKeyDown = (event) => {
    if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close(); return; }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) { setOpen(true); return; }
      if (!matches.length) return;
      const next = event.key === 'ArrowDown' ? Math.min(activeIndex + 1, matches.length - 1) : Math.max(activeIndex - 1, 0);
      setActiveIndex(next);
      document.getElementById(`${id}-option-${next}`)?.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (event.key === 'Enter' && open) { event.preventDefault(); if (matches[activeIndex]) pick(matches[activeIndex]); else if (matches.length === 1) pick(matches[0]); }
  };
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-charcoal">{label} <span className="text-red-700">*</span></label>
      <div className="relative">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-charcoal/45" />
        <input
          ref={input} id={id} role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={open ? `${id}-options` : undefined}
          aria-activedescendant={open && activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined} autoComplete="off"
          className={`${poInput} !pl-9 !pr-9`}
          placeholder={picked ? '' : 'Search a component by name or code'}
          value={open ? query : picked ? `${picked.name} (${picked.code})` : ''}
          onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onBlur={close}
          onChange={(event) => { setOpen(true); setActiveIndex(-1); setQuery(event.target.value); }}
          onKeyDown={onKeyDown}
        />
        <button type="button" tabIndex={-1} aria-label="Show the components" className="absolute inset-y-0 right-0 flex items-center rounded-r-lg px-2.5 text-sage hover:bg-sage/10" onMouseDown={(event) => event.preventDefault()} onClick={() => { if (open) close(); else { setOpen(true); input.current?.focus(); } }}><ChevronDown size={15} /></button>
      </div>
      {/* Opens inside the dialog (not over it), so the dialog never cuts the list off. */}
      {open && (
          <div className="mt-1 rounded-lg border border-cardline bg-white shadow-md">
            <ul id={`${id}-options`} role="listbox" aria-label="Components" className="max-h-56 overflow-auto">
              {matches.map((o, index) => (
                <li key={o.id} id={`${id}-option-${index}`} role="option" aria-selected={o.id === picked?.id}
                  className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm text-charcoal hover:bg-sage/10 ${index === activeIndex ? 'bg-sage/15' : ''}`}
                  onMouseDown={(event) => event.preventDefault()} onClick={() => pick(o)}>
                  <span className="min-w-0">
                    <span className="block break-words font-semibold">{o.name}{o.nameHindi ? <span className="font-normal text-charcoal/60"> · {o.nameHindi}</span> : null}</span>
                    <span className="block text-xs text-charcoal/60"><span className="font-mono">{o.code}</span> · {num(o.currentStock)} {o.unit} in stock · {o.kind === 'medicine' ? 'Medicine' : 'Raw material'}</span>
                  </span>
                  {o.id === picked?.id && <Check size={14} className="shrink-0 text-sage" />}
                </li>
              ))}
            </ul>
            {!matches.length && <p role="status" className="px-3 py-2 text-sm text-charcoal/60">{options.length ? `No component matches "${query.trim()}". Check the spelling, or search by the code.` : 'Every component is already in this formulation.'}</p>}
          </div>
      )}
    </div>
  );
}

const signedQty = (delta, unit) => `${delta > 0 ? '+' : '−'}${num(Math.abs(delta))} ${unit}`;
const num6 = (v) => String(Math.round(Number(v) * 1e6) / 1e6);
// Units that convert by themselves (as on the server): how many `to` one `from` is, or null when someone has to tell it.
const UNIT_SIZE = { g: ['weight', 1], kg: ['weight', 1000], mg: ['weight', 0.001], ml: ['volume', 1], litre: ['volume', 1000] };
const unitFactor = (from, to) => {
  if (from === to) return 1;
  const a = UNIT_SIZE[from]; const b = UNIT_SIZE[to];
  return a && b && a[0] === b[0] ? a[1] / b[1] : null;
};
// A size the component already has in Stocks (grams per spoon, drops per ml), in the formulation's unit; '' if none.
const knownPer = (c, unit) => {
  if (c.unit === 'spoon' && Number(c.gramsPerSpoon) > 0 && unitFactor('g', unit) !== null) return num6(Number(c.gramsPerSpoon) * unitFactor('g', unit));
  if (c.unit === 'drop' && Number(c.dropsPerMl) > 0 && unitFactor('ml', unit) !== null) return num6(unitFactor('ml', unit) / Number(c.dropsPerMl));
  return '';
};
// "(1 tablet = 0.5 g)" for a size the doctor told.
const perText = (g, unit) => (g.perSet ? ` (1 ${g.unit} = ${num6(g.per)} ${unit})` : '');

// "Add formulation": the doctor names it, says how much was made and of what. Saving takes the components out of stock.
// With `item`, the same form edits it (doctor / admin): name, unit, amount, components added, removed or changed.
// - `fresh` (nothing has happened to it since it was made): saving corrects that making, so components go back to stock
//   or out of it by the difference and the stock becomes the new amount.
// - Otherwise only the recipe changes, for the next "Make more"; the stock and the components stay as they are.
function FormulationModal({ open, item = null, onClose, onSaved, components }) {
  const editing = Boolean(item);
  const fix = Boolean(item?.recipe?.fresh);
  const stock = Number(item?.currentStock || 0);
  const unitLocked = editing && !fix && stock > 0;
  const start = () => (item
    ? { name: item.name, unit: item.unit, amount: num(item.recipe.made), note: item.recipe.note || '', minLevel: Number(item.minLevel) > 0 ? num(item.minLevel) : '', rows: item.recipe.ingredients.map((g) => ({ id: g.id, qty: num(g.qty), per: g.perSet ? num6(g.per) : '', gone: g.missing ? g.name : '' })) }
    : { name: '', unit: 'ml', amount: '', note: '', minLevel: '', rows: [{ id: '', qty: '', per: '' }] });
  const uid = useId();
  const [form, setForm] = useState(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (open) { setForm(start()); setError(''); } }, [open, item]); // eslint-disable-line react-hooks/exhaustive-deps
  const byId = useMemo(() => new Map(components.map((c) => [c.id, c])), [components]);
  // What each component had in the recipe being edited (only a correction moves stock by the difference).
  const before = useMemo(() => new Map((fix ? item.recipe.ingredients : []).map((g) => [g.id, { qty: Number(g.qty), name: g.name, unit: g.unit, missing: g.missing }])), [item, fix]);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setRow = (index, patch) => setForm((f) => ({ ...f, rows: f.rows.map((r, n) => (n === index ? { ...r, ...patch, gone: '' } : r)) }));
  // A new unit: a size told for the old unit is carried over when it converts (g -> kg), otherwise asked again.
  const setUnit = (unit) => setForm((f) => ({ ...f, unit, rows: f.rows.map((r) => {
    const c = byId.get(r.id);
    if (!c || unitFactor(c.unit, unit) !== null) return { ...r, per: '' };
    const k = unitFactor(f.unit, unit);
    return { ...r, per: Number(r.per) > 0 && k !== null ? num6(Number(r.per) * k) : knownPer(c, unit) };
  }) }));
  const rows = form.rows.map((r) => {
    const c = byId.get(r.id) || null;
    // How much leaves stock now: all of it for a new formulation, the difference for a correction, nothing otherwise.
    const out = !c ? 0 : !editing ? Number(r.qty) || 0 : fix ? round3((Number(r.qty) || 0) - (before.get(r.id)?.qty || 0)) : 0;
    // 1 tablet = ? g: asked when the units do not say it themselves.
    const ask = Boolean(c) && unitFactor(c.unit, form.unit) === null;
    const per = !c ? null : ask ? (Number(r.per) > 0 ? Number(r.per) : null) : unitFactor(c.unit, form.unit);
    const inUnit = per !== null && Number(r.qty) > 0 ? round3(Number(r.qty) * per) : null;
    return { ...r, c, out, ask, inUnit, short: c && out > Number(c.currentStock) ? round3(out - Number(c.currentStock)) : 0 };
  });
  // What the components come to in the formulation's unit, when every one of them is known. User, 2026-12-17: it must be
  // exactly the amount made; more or less, the formulation is not made.
  const total = rows.length && rows.every((r) => r.inUnit !== null) ? round3(rows.reduce((s, r) => s + r.inUnit, 0)) : null;
  const made = Number(form.amount) > 0 ? Number(form.amount) : 0;
  const addsUp = total !== null && made > 0 && Math.abs(total - made) <= 0.001;
  const noSize = rows.filter((r) => r.ask && !(Number(r.per) > 0));
  // Components taken out of a fresh formulation go back to stock.
  const removed = [...before].filter(([id, g]) => !g.missing && !form.rows.some((r) => r.id === id)).map(([id, g]) => ({ id, name: g.name, unit: g.unit, out: -g.qty }));
  const short = rows.filter((r) => r.short > 0);
  const unchanged = editing && form.name.trim() === item.name && form.unit === item.unit && Number(form.amount) === Number(item.recipe.made) && form.note.trim() === (item.recipe.note || '') && Number(form.minLevel || 0) === Number(item.minLevel || 0)
    && form.rows.length === item.recipe.ingredients.length && form.rows.every((r) => item.recipe.ingredients.some((g) => g.id === r.id && Number(g.qty) === Number(r.qty) && Number(r.per || 0) === (g.perSet ? Number(g.per) : 0)));
  const blocker = !form.name.trim() ? 'Enter the name of the formulation.'
    : !(Number(form.amount) > 0) ? `Enter how much ${form.name.trim()} ${editing && !fix ? 'the recipe makes' : 'was made'}.`
      : rows.some((r) => !r.c) ? 'Choose the component in every row, or remove the empty row.'
        : rows.some((r) => !(Number(r.qty) > 0)) ? 'Enter an amount above 0 for every component.'
          : noSize.length ? `Enter how many ${form.unit} one ${noSize[0].c.unit} of ${noSize[0].c.name} is.`
            : !addsUp ? `The components must add up to exactly ${num(made)} ${form.unit}.`
              : short.length ? `Not enough stock of ${short.map((r) => r.c.name).join(', ')}.`
                : unchanged ? 'Nothing is changed yet.' : '';
  const submit = async (e) => {
    e.preventDefault();
    if (blocker) return;
    setBusy(true); setError('');
    const payload = { name: form.name, unit: form.unit, amount: form.amount, note: form.note, minLevel: form.minLevel || 0, ingredients: rows.map((r) => ({ id: r.id, qty: r.qty, per: r.ask ? r.per : '' })) };
    try {
      const { data } = editing ? await api.put(`/stocks/${item.id}/formulation`, payload) : await api.post('/stocks/formulations', payload);
      onSaved(data);
    } catch (err) { setError(err.response?.data?.message || (editing ? 'Could not save the formulation' : 'Could not make the formulation')); } finally { setBusy(false); }
  };
  const moving = [...rows.filter((r) => r.c && r.out).map((r) => ({ name: r.c.name, unit: r.c.unit, out: r.out })), ...removed];
  return (
    <Modal open={open} onClose={() => !busy && onClose()} title={editing ? `Edit ${item.name}` : 'Add formulation'} className="max-w-2xl">
      <form onSubmit={submit} className="space-y-4">
        <ErrorText>{error}</ErrorText>
        {editing && (
          <p className="rounded-lg bg-[#F3EEE2] px-3 py-2 text-xs text-charcoal/75">
            {fix ? <>Nothing has been used or made more since it was made, so saving <b>corrects that making</b>: components go back to stock or out of it by the difference, and the stock becomes the new amount.</>
              : <>It has been used or made more since it was made, so saving changes <b>only the recipe</b>, for the next "Make more". The {num(stock)} {item.unit} in stock and the components stay as they are.</>}
          </p>
        )}
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          <FieldLabel label="Formulation name" required><input className={poInput} maxLength={120} value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Medhya Mix" /></FieldLabel>
          <div className="grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)]">
            <FieldLabel label={`${editing && !fix ? 'Recipe makes' : 'Amount made'} (${form.unit})`} required><input className={poInput} type="text" inputMode="decimal" autoComplete="off" value={form.amount} onChange={(e) => set({ amount: decimal(e.target.value) })} /></FieldLabel>
            <div>
              <p className="mb-1 text-sm font-medium text-charcoal">Unit<span className="text-red-700"> *</span></p>
              <div className="flex flex-wrap gap-1.5">{FORMULATION_UNITS.map((u) => <Chip key={u} active={form.unit === u} disabled={unitLocked && u !== form.unit} onClick={() => setUnit(u)}>{u}</Chip>)}</div>
              {unitLocked && <p className="mt-1 text-xs text-charcoal/55">The unit stays {item.unit} while there is stock of it.</p>}
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-bold text-charcoal">{editing && !fix ? 'Components in the recipe' : 'Components used'}</p>
            {!components.length && <p className="rounded-lg bg-[#FFF7ED] px-3 py-2 text-xs font-semibold text-[#9A3412]">There are no components yet. Add them in the Components tab first.</p>}
            {rows.map((r, index) => (
              <div key={index} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 rounded-lg border border-cardline bg-[#FBF7ED]/60 p-2.5 sm:grid-cols-[minmax(0,1fr)_150px_auto]">
                <div className="col-span-2 min-w-0 sm:col-span-1">
                  <ComponentPicker label={`Component ${index + 1}`} picked={r.c} options={components.filter((c) => c.id === r.id || !form.rows.some((x) => x.id === c.id))} onPick={(c) => setRow(index, { id: c.id, per: c.id === r.id ? r.per : knownPer(c, form.unit) })} />
                  {r.gone && !r.c && <p className="mt-1 text-[11px] font-bold text-[#8C3B2E]">{r.gone} is not in Stocks any more: choose another component or remove this row.</p>}
                  {r.c && (
                    <p className={`mt-1 text-[11px] ${r.short ? 'font-bold text-[#8C3B2E]' : 'text-charcoal/60'}`}>
                      {num(r.c.currentStock)} {r.c.unit} in stock
                      {editing && fix && r.out ? ` · ${r.out > 0 ? `${num(r.out)} ${r.c.unit} more taken out` : `${num(-r.out)} ${r.c.unit} back to stock`}` : ''}
                      {r.short ? ` · ${num(r.short)} ${r.c.unit} short` : ''}
                    </p>
                  )}
                </div>
                <FieldLabel label={`Amount${r.c ? ` (${r.c.unit})` : ''}`} required>
                  <input aria-label={`Component ${index + 1} amount`} className={poInput} type="text" inputMode="decimal" autoComplete="off" value={r.qty} onChange={(e) => setRow(index, { qty: decimal(e.target.value) })} />
                </FieldLabel>
                <button type="button" className="mt-6 rounded p-2 text-[#8C3B2E] hover:bg-red-50 disabled:opacity-40" disabled={form.rows.length === 1} aria-label={`Remove component ${index + 1}`} onClick={() => set({ rows: form.rows.filter((_, n) => n !== index) })}><X size={15} /></button>
                {/* A component in another unit: how much one of it is in the formulation's unit (asked when the units do not say it). */}
                {r.c && r.c.unit !== form.unit && (r.ask || r.inUnit !== null) && (
                  <div className="col-span-full flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-dashed border-cardline pt-2 text-xs text-charcoal/70">
                    {r.ask && (
                      <>
                        <label htmlFor={`${uid}-per-${index}`} className="font-medium text-charcoal">1 {r.c.unit} =<span className="text-red-700"> *</span></label>
                        <input id={`${uid}-per-${index}`} aria-label={`1 ${r.c.unit} of ${r.c.name} in ${form.unit}`} className="h-8 w-24 rounded-md border border-cardline bg-white px-2 text-xs text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20" type="text" inputMode="decimal" autoComplete="off" value={r.per} onChange={(e) => setRow(index, { per: decimal(e.target.value) })} />
                        <span className="font-medium text-charcoal">{form.unit}</span>
                        {!(Number(r.per) > 0) && <span className="text-charcoal/55">how much one {r.c.unit} is in {form.unit}, so the components can be added up</span>}
                      </>
                    )}
                    {r.inUnit !== null && <span>{r.ask ? '· ' : ''}{num(r.qty)} {r.c.unit} = <b className="text-charcoal">{num(r.inUnit)} {form.unit}</b></span>}
                  </div>
                )}
              </div>
            ))}
            <Button size="sm" variant="outline" disabled={form.rows.length >= 40 || form.rows.length >= components.length} onClick={() => set({ rows: [...form.rows, { id: '', qty: '', per: '' }] })}><Plus size={13} />Add component</Button>
            {/* The running total: the components must come to exactly the amount made. */}
            {rows.some((r) => r.c) && (
              <div role="status" className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${total === null || !made ? 'border-cardline bg-white text-charcoal/65' : addsUp ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-[#E7B9AE] bg-[#FBEDEA] text-[#8C3B2E]'}`}>
                {addsUp ? <Check size={15} className="mt-0.5 shrink-0" /> : null}
                <p>
                  {total === null ? `Components total: fill in every amount${rows.some((r) => r.ask) ? ` and every "1 ... = ? ${form.unit}"` : ''} to add them up.`
                    : !made ? <>Components total: <b>{num(total)} {form.unit}</b>. Enter the amount {editing && !fix ? 'the recipe makes' : 'made'}.</>
                      : addsUp ? <>Components total: <b>{num(total)} {form.unit}</b>, the same as the amount {editing && !fix ? 'the recipe makes' : 'made'}.</>
                        : <>Components total: <b>{num(total)} {form.unit}</b>, but the amount {editing && !fix ? 'the recipe makes' : 'made'} is <b>{num(made)} {form.unit}</b>: {num(Math.abs(round3(total - made)))} {form.unit} too {total > made ? 'much' : 'little'}. They must be equal.</>}
                </p>
              </div>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px]">
            <FieldLabel label="Note"><input className={poInput} maxLength={500} value={form.note} onChange={(e) => set({ note: e.target.value })} placeholder="Optional" /></FieldLabel>
            <FieldLabel label={`Minimum level (${form.unit})`}><input className={poInput} type="text" inputMode="decimal" autoComplete="off" value={form.minLevel} onChange={(e) => set({ minLevel: decimal(e.target.value) })} placeholder="Optional" /></FieldLabel>
          </div>
        </fieldset>
        {!blocker && (
          <div className="rounded-lg border border-cardline bg-white p-3 text-sm">
            <p className="font-semibold text-charcoal">When you save</p>
            {!editing && <p className="mt-1 text-charcoal/75"><b>{form.name.trim()}</b>: <b className="text-emerald-700">+{num(form.amount)} {form.unit}</b></p>}
            {editing && fix && <p className="mt-1 text-charcoal/75"><b>{form.name.trim()}</b> stock: {num(stock)} → <b>{num(form.amount)} {form.unit}</b></p>}
            {editing && !fix && <p className="mt-1 text-charcoal/75">Next "Make more": <b>{num(form.amount)} {form.unit}</b> takes {rows.map((r) => `${r.c.name} ${num(r.qty)} ${r.c.unit}`).join(' + ')}. Nothing moves now.</p>}
            {moving.length > 0 && <p className="mt-0.5 text-charcoal/75">{moving.map((m) => `${m.name} ${signedQty(-m.out, m.unit)}`).join(' · ')}</p>}
            {editing && fix && !moving.length && <p className="mt-0.5 text-charcoal/60">No component moves.</p>}          </div>
        )}
        {blocker && <p className="text-xs text-charcoal/60">{blocker}</p>}
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy || Boolean(blocker)}>{busy ? 'Saving...' : editing ? 'Save changes' : 'Make formulation'}</Button></div>
      </form>
    </Modal>
  );
}

// "Make more": more of a formulation, with its components taken out of stock in the proportion it was first made.
function MakeMoreModal({ item, onClose, onSaved }) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setAmount(''); setNote(''); setError(''); }, [item]);
  if (!item) return null;
  const r = item.recipe;
  const qty = Number(amount) > 0 ? Number(amount) : 0;
  const parts = r.ingredients.map((g) => ({ ...g, need: round3((qty * g.qty) / r.made) }));
  const gone = parts.filter((p) => p.missing);
  const short = parts.filter((p) => !p.missing && p.need > p.available);
  const blocker = gone.length ? `${gone.map((p) => p.name).join(', ')} is not in Stocks any more, so this formulation cannot be made again. Make a new formulation instead.`
    : !r.addsUp ? `The components of ${item.name} do not add up to the ${num(r.made)} ${item.unit} its recipe makes. The doctor corrects it with "Edit" first.`
    : !qty ? `Enter how much more ${item.name} is made.` : short.length ? `Not enough stock of ${short.map((p) => p.name).join(', ')}.` : '';
  const submit = async (e) => {
    e.preventDefault();
    if (blocker) return;
    setBusy(true); setError('');
    try { const { data } = await api.post(`/stocks/${item.id}/make`, { amount, note }); onSaved(data); }
    catch (err) { setError(err.response?.data?.message || 'Could not make more'); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={() => !busy && onClose()} title={`Make more ${item.name}`} className="max-w-lg">
      <form onSubmit={submit} className="space-y-3">
        <ErrorText>{error}</ErrorText>
        <p className="text-sm text-charcoal/70">In stock now: <b>{num(item.currentStock)} {item.unit}</b>. It was made as {num(r.made)} {item.unit} from the components below; more is made in the same proportion.</p>
        <FieldLabel label={`How much more is made (${item.unit})`} required><input className={poInput} type="text" inputMode="decimal" autoComplete="off" autoFocus value={amount} onChange={(e) => setAmount(decimal(e.target.value))} disabled={busy} /></FieldLabel>
        <div className="overflow-x-auto rounded-lg border border-cardline">
          <table className="w-full text-sm">
            <thead className="bg-[#FBF7ED] text-[10.5px] font-bold uppercase tracking-wide text-charcoal/60"><tr><th className="px-3 py-2 text-left">Component</th><th className="px-3 py-2 text-right">Taken out</th><th className="px-3 py-2 text-right">In stock</th></tr></thead>
            <tbody>{parts.map((p) => {
              const bad = p.missing || p.need > p.available;
              return <tr key={p.id} className={`border-t border-[#F0E8D8] ${bad ? 'bg-[#FFF7ED]' : ''}`}><td className="px-3 py-2"><b>{p.name}</b><div className="font-mono text-[11px] text-charcoal/55">{p.code}</div></td><td className="px-3 py-2 text-right font-mono font-bold text-[#8C3B2E]">{qty ? `−${num(p.need)}` : '-'} {p.unit}</td><td className="px-3 py-2 text-right font-mono">{num(p.available)} {p.unit}{p.missing ? <div className="text-[10px] font-bold text-[#8C3B2E]">NOT IN STOCKS</div> : bad ? <div className="text-[10px] font-bold text-[#C2410C]">SHORT</div> : null}</td></tr>;
            })}</tbody>
          </table>
        </div>
        <FieldLabel label="Note"><input className={poInput} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" disabled={busy} /></FieldLabel>
        {blocker && <p className={`text-xs ${gone.length || short.length ? 'font-semibold text-[#8C3B2E]' : 'text-charcoal/60'}`}>{blocker}</p>}
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy || Boolean(blocker)}>{busy ? 'Saving...' : 'Make more'}</Button></div>
      </form>
    </Modal>
  );
}

// One formulation: its stock, what it was made of, and its buttons. `canManage` (doctor / admin): edit, reduce, delete;
// `canMake` (also the Medicine Department): make more. Its stock goes down by itself when it is used.
function FormulationCard({ item, focused, canManage, canMake, onMake, onReduce, onLedger, onEdit, onDelete }) {
  const [details, setDetails] = useState(focused);
  const ref = useRef(null);
  useEffect(() => { if (focused) { setDetails(true); ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } }, [focused]);
  const r = item.recipe;
  return (
    <li ref={ref} className={`rounded-[14px] border bg-white p-4 ${focused ? 'border-sage shadow-[0_0_0_1px_#657B6C]' : 'border-[#E8DFCB]'}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-[15px] font-bold text-charcoal"><FlaskConical size={16} className="text-sage" />{item.name}{item.low ? <Badge tone="orange">Low</Badge> : null}</p>
          <p className="font-mono text-[11px] text-charcoal/55">{item.code}</p>
        </div>
        <div className="text-right">
          <p className="font-mono text-[20px] font-extrabold leading-tight text-charcoal">{num(item.currentStock)} <span className="text-[13px] font-semibold text-charcoal/60">{item.unit}</span></p>
          <p className="text-[11px] text-charcoal/55">in stock{Number(item.minLevel) > 0 ? ` · min ${num(item.minLevel)}` : ''}</p>
        </div>
      </div>
      {r && <p className="mt-2 text-sm text-charcoal/75">Made as <b>{num(r.made)} {item.unit}</b> from {r.ingredients.map((g) => `${g.name} ${num(g.qty)} ${g.unit}${perText(g, item.unit)}`).join(' + ')}</p>}
      {r && <p className="mt-0.5 text-xs text-charcoal/55">Components in stock now make about {num(r.canMake)} {item.unit} more{r.byName ? ` · first made by ${r.byName} on ${day(r.at)}` : ''}{r.editedByName ? ` · edited by ${r.editedByName} on ${day(r.editedAt)}` : ''}</p>}
      {r && !r.addsUp && (
        <p role="alert" className="mt-2 rounded-lg bg-[#FFF7ED] px-3 py-2 text-xs font-semibold text-[#9A3412]">
          {r.total === null ? `Some components are in another unit without their size (like "1 tablet = ? ${item.unit}"), so they cannot be added up to the ${num(r.made)} ${item.unit} the recipe makes.` : `Its components come to ${num(r.total)} ${item.unit}, but the recipe makes ${num(r.made)} ${item.unit}.`} {canManage ? 'Use "Edit" to make them equal; until then no more is made.' : 'The doctor corrects it with "Edit"; until then no more is made.'}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {canMake && r && <Button size="sm" disabled={!r.addsUp} onClick={() => onMake(item)}><Plus size={13} />Make more</Button>}
        {canManage && r && <Button size="sm" variant="outline" onClick={() => onEdit(item)}><Pencil size={13} />Edit</Button>}
        {canManage && <Button size="sm" variant="ghost" onClick={() => onReduce(item)}><Minus size={13} />Reduce</Button>}
        {r && <Button size="sm" variant="ghost" aria-expanded={details} onClick={() => setDetails((v) => !v)}>{details ? 'Hide components' : 'Show components'}</Button>}
        <Button size="sm" variant="ghost" aria-label={`Ledger of ${item.code}`} title="Ledger" onClick={() => onLedger(item)}><History size={13} /></Button>
        {canManage && onDelete && <Button size="sm" variant="ghost" aria-label={`Delete ${item.code}`} title="Delete" onClick={() => onDelete(item)}><Trash2 size={13} className="text-[#8C3B2E]" /></Button>}
      </div>
      {details && r && (
        <div className="mt-3 overflow-x-auto rounded-lg border border-cardline">
          <table className="w-full text-sm">
            <thead className="bg-[#FBF7ED] text-[10.5px] font-bold uppercase tracking-wide text-charcoal/60"><tr><th className="px-3 py-2 text-left">Component</th><th className="px-3 py-2 text-right">In {num(r.made)} {item.unit}</th><th className="px-3 py-2 text-right">In stock</th></tr></thead>
            <tbody>{r.ingredients.map((g) => <tr key={g.id} className="border-t border-[#F0E8D8]"><td className="px-3 py-2"><b>{g.name}</b><div className="font-mono text-[11px] text-charcoal/55">{g.code}</div></td><td className="px-3 py-2 text-right font-mono">{num(g.qty)} {g.unit}{g.per !== null && g.unit !== item.unit ? <div className="text-[11px] text-charcoal/55">= {num(g.qty * g.per)} {item.unit}{g.perSet ? ` · 1 ${g.unit} = ${num6(g.per)} ${item.unit}` : ''}</div> : null}</td><td className="px-3 py-2 text-right font-mono">{num(g.available)} {g.unit}{g.missing ? <div className="text-[10px] font-bold text-[#8C3B2E]">NOT IN STOCKS</div> : null}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </li>
  );
}

// Combined Formulation tab of the Stocks page: the formulations made from components.
// `focusId`: the formulation to open (asked for from a component's "used in").
// `canCreate` (doctor / admin): add, edit, reduce and delete formulations; `canMake` (also the Medicine Department): make more.
export default function FormulaTab({ items, focusId = '', canCreate, canMake, onChanged, onReduce, onLedger, onDelete }) {
  const formulations = useMemo(() => items.filter((i) => i.kind === 'formulation').sort((a, b) => String(a.name).localeCompare(String(b.name))), [items]);
  const components = useMemo(() => items.filter((i) => i.kind === 'component' || i.kind === 'medicine').sort((a, b) => String(a.name).localeCompare(String(b.name))), [items]);
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [making, setMaking] = useState(null);
  const [notice, setNotice] = useState(null);
  useEffect(() => { if (!notice) return undefined; const t = setTimeout(() => setNotice(null), 15000); return () => clearTimeout(t); }, [notice]);
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = formulations.filter((f) => matchesText(f, terms));
  const done = (data) => {
    setAdding(false); setEditing(null); setMaking(null);
    setNotice({ title: data.message || 'Saved', parts: data.components || [] });
    onChanged();
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {formulations.length > 0 && <div className="relative min-w-[200px] flex-1 sm:max-w-sm"><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-charcoal/45" /><input className={`${poInput} !pl-9`} placeholder="Find a formulation" aria-label="Find a formulation" value={query} onChange={(e) => setQuery(e.target.value)} /></div>}
        {canCreate && <Button className="ml-auto" onClick={() => setAdding(true)}><Plus size={15} />Add formulation</Button>}
      </div>
      {notice && (
        <div role="status" className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <Check size={16} className="mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{notice.title}</p>
            {notice.parts.length > 0 && <p className="mt-0.5">Components: {notice.parts.map((p) => `${p.name} ${signedQty(p.delta ?? -p.quantity, p.unit)} (now ${num(p.currentStock)})`).join(' · ')}</p>}
          </div>
          <button type="button" aria-label="Close this message" className="rounded p-1 hover:bg-emerald-100" onClick={() => setNotice(null)}><X size={14} /></button>
        </div>
      )}
      {!formulations.length ? (
        <div className="rounded-[14px] border border-dashed border-[#E8DFCB] bg-white p-8 text-center">
          <FlaskConical size={22} className="mx-auto text-sage" />
          <p className="mt-2 text-sm font-semibold text-charcoal">No formulation yet</p>
          <p className="mt-1 text-sm text-charcoal/60">{canCreate ? 'Use "Add formulation" to make the first one from the components.' : 'The doctor adds a formulation. Once it is made, you can make more of it here.'}</p>
        </div>
      ) : !shown.length ? <p className="rounded-[14px] border border-[#E8DFCB] bg-white p-6 text-center text-sm text-charcoal/55">No formulation matches the search.</p>
        : <ul className="grid gap-3 xl:grid-cols-2">{shown.map((f) => <FormulationCard key={f.id} item={f} focused={f.id === focusId} canManage={canCreate} canMake={canMake} onMake={setMaking} onReduce={onReduce} onLedger={onLedger} onEdit={setEditing} onDelete={onDelete} />)}</ul>}
      <FormulationModal open={adding} components={components} onClose={() => setAdding(false)} onSaved={done} />
      <FormulationModal open={Boolean(editing)} item={editing} components={components} onClose={() => setEditing(null)} onSaved={done} />
      <MakeMoreModal item={making} onClose={() => setMaking(null)} onSaved={done} />
    </div>
  );
}
