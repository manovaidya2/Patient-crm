// KRA & KPI setup: the card of each role. A card is a list of KRAs; each KRA has KPIs. A KPI is either counted by the
// CRM (picked from the list of what the CRM can count for that role) or entered by hand each month. The Admin, the
// Manager and HR add, rename, switch off and remove KRAs and KPIs here, and set each target and weight.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import api from '../api/axios.js';
import Badge from '../components/ui/Badge.jsx';
import Button from '../components/ui/Button.jsx';
import { Section } from '../components/ui/Layout.jsx';
import { alertBox, field, fieldLabel, messageOf, noteBox, whenOf } from '../daily/shared.jsx';

const small = `${field} w-full`;
const iconButton = 'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-cardline bg-white text-charcoal transition hover:bg-[#FBF7ED] disabled:cursor-not-allowed disabled:opacity-40';
let seq = 0;
const newId = () => { seq += 1; return `n${Date.now().toString(36)}${seq}`; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const numberOrBlank = (value) => (value === '' || value === null || value === undefined ? null : Number(value));

// One KPI of a KRA: its name, target, weight, whether it is scored, and on / off / remove. A "done in time" KPI
// (`allow`: the times that can be allowed) also has the time allowed after the work came.
function KpiRow({ kpi, canEdit, allow, onChange, onRemove }) {
  const off = kpi.active === false;
  const unit = kpi.unit === 'percent' ? '%' : '';
  const id = `kpi-${kpi.id}`;
  return (
    <li className={`border-t border-[#F1E9D8] py-3 ${off ? 'opacity-60' : ''}`}>
      <div className="grid gap-x-3 gap-y-2 lg:grid-cols-[minmax(0,1fr)_128px_84px_132px_auto] lg:items-end">
        <div className="min-w-0">
          <label className={fieldLabel} htmlFor={`${id}-name`}>KPI {kpi.source === 'manual' ? <Badge tone="purple" className="ml-1">Entered by hand</Badge> : <Badge tone="teal" className="ml-1">Counted by the CRM</Badge>}{off && <Badge tone="inactive" className="ml-1">Switched off</Badge>}</label>
          <input id={`${id}-name`} disabled={!canEdit} required minLength={2} maxLength={120} value={kpi.name} onChange={(e) => onChange({ name: e.target.value })} className={small} />
          {kpi.source === 'manual'
            ? <input aria-label={`How ${kpi.name} is measured`} disabled={!canEdit} maxLength={300} value={kpi.how || ''} onChange={(e) => onChange({ how: e.target.value })} placeholder="How it is measured (optional)" className={`${small} mt-1.5 text-[12px]`} />
            : <p className="mt-1 text-[11.5px] text-charcoal/55">{kpi.how}</p>}
          {allow && (
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <label className="text-[12px] font-semibold text-charcoal/70" htmlFor={`${id}-allow`}>Time allowed</label>
              <select id={`${id}-allow`} disabled={!canEdit} value={kpi.allow ?? 0} onChange={(e) => onChange({ allow: Number(e.target.value) })} className={`${field} w-56 text-[12.5px]`}>{allow.map((label, index) => <option key={label} value={index}>{label}</option>)}</select>
            </div>
          )}
        </div>
        <div>
          <label className={fieldLabel} htmlFor={`${id}-target`}>{kpi.better === 'low' ? 'Target: at most' : 'Target'}{unit ? ` (${unit})` : ' (a month)'}</label>
          <input id={`${id}-target`} disabled={!canEdit} type="number" min={0} max={kpi.unit === 'percent' ? 100 : 1000000} step="any" value={kpi.target ?? ''} onChange={(e) => onChange({ target: numberOrBlank(e.target.value) })} placeholder="Not set" className={small} />
        </div>
        <div>
          <label className={fieldLabel} htmlFor={`${id}-weight`}>Weight</label>
          <input id={`${id}-weight`} disabled={!canEdit} type="number" min={0} max={100} step="any" required value={kpi.weight ?? 1} onChange={(e) => onChange({ weight: e.target.value === '' ? '' : Number(e.target.value) })} className={small} />
        </div>
        <div>
          <label className={fieldLabel} htmlFor={`${id}-scored`}>In the score</label>
          <select id={`${id}-scored`} disabled={!canEdit} value={kpi.scored === false ? 'no' : 'yes'} onChange={(e) => onChange({ scored: e.target.value === 'yes' })} className={small}><option value="yes">Scored</option><option value="no">Only shown</option></select>
        </div>
        {canEdit && (
          <div className="flex items-center gap-1.5">
            <Button variant="outline" size="sm" onClick={() => onChange({ active: off })}>{off ? 'Switch on' : 'Switch off'}</Button>
            <button type="button" aria-label={`Remove ${kpi.name}`} title="Remove from the card" onClick={onRemove} className={iconButton}><Trash2 size={14} /></button>
          </div>
        )}
      </div>
    </li>
  );
}

// Add a KPI to a KRA: one the CRM counts (from the list of the role), or one entered by hand.
function AddKpi({ free, onAdd }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState(free.length ? 'auto' : 'manual');
  const [measure, setMeasure] = useState('');
  const [form, setForm] = useState({ name: '', unit: 'number', better: 'high', how: '' });
  const picked = free.find((m) => m.key === measure) || null;
  const close = () => { setOpen(false); setMeasure(''); setForm({ name: '', unit: 'number', better: 'high', how: '' }); };
  const add = (e) => {
    e.preventDefault();
    if (kind === 'auto') { if (!picked) return; onAdd({ id: newId(), name: picked.label, how: picked.how, source: 'auto', measure: picked.key, unit: picked.unit, better: picked.better, target: null, weight: 1, scored: picked.scored, active: true, ...(picked.timed ? { allow: 0 } : {}) }); }
    else onAdd({ id: newId(), name: form.name.trim(), how: form.how.trim(), source: 'manual', measure: '', unit: form.unit, better: form.better, target: null, weight: 1, scored: true, active: true });
    close();
  };
  if (!open) return <Button variant="ghost" size="sm" className="mt-2" onClick={() => { setKind(free.length ? 'auto' : 'manual'); setOpen(true); }}><Plus size={14} />Add a KPI</Button>;
  return (
    <form onSubmit={add} className="mt-3 space-y-3 rounded-lg bg-[#FBF7ED] p-3">
      <fieldset className="flex flex-wrap gap-x-5 gap-y-1.5">
        <legend className={fieldLabel}>Where does the number come from?</legend>
        <label className="inline-flex items-center gap-1.5 text-[13px] text-charcoal"><input type="radio" name="kpi-kind" checked={kind === 'auto'} disabled={!free.length} onChange={() => setKind('auto')} className="h-4 w-4 accent-[#657B6C]" />The CRM counts it{!free.length && ' (everything the CRM counts for this role is already on the card)'}</label>
        <label className="inline-flex items-center gap-1.5 text-[13px] text-charcoal"><input type="radio" name="kpi-kind" checked={kind === 'manual'} onChange={() => setKind('manual')} className="h-4 w-4 accent-[#657B6C]" />We enter it by hand each month</label>
      </fieldset>
      {kind === 'auto' ? (
        <div>
          <label className={fieldLabel} htmlFor="add-measure">What the CRM counts</label>
          <select id="add-measure" required value={measure} onChange={(e) => setMeasure(e.target.value)} className={small}><option value="">Choose…</option>{free.map((m) => <option key={m.key} value={m.key}>{m.label}{m.unit === 'percent' ? ' (%)' : ''}</option>)}</select>
          {picked && <p className="mt-1 text-[11.5px] text-charcoal/65">{picked.how}</p>}
        </div>
      ) : (
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_150px_170px]">
          <div><label className={fieldLabel} htmlFor="add-name">Name of the KPI</label><input id="add-name" required minLength={2} maxLength={120} value={form.name} onChange={(e) => setForm((old) => ({ ...old, name: e.target.value }))} placeholder="For example: Parent feedback rating" className={small} /></div>
          <div><label className={fieldLabel} htmlFor="add-unit">The value is</label><select id="add-unit" value={form.unit} onChange={(e) => setForm((old) => ({ ...old, unit: e.target.value }))} className={small}><option value="number">A number</option><option value="percent">A percent</option></select></div>
          <div><label className={fieldLabel} htmlFor="add-better">What is good</label><select id="add-better" value={form.better} onChange={(e) => setForm((old) => ({ ...old, better: e.target.value }))} className={small}><option value="high">More is better</option><option value="low">Less is better</option></select></div>
          <div className="sm:col-span-3"><label className={fieldLabel} htmlFor="add-how">How it is measured (optional)</label><input id="add-how" maxLength={300} value={form.how} onChange={(e) => setForm((old) => ({ ...old, how: e.target.value }))} className={small} /></div>
        </div>
      )}
      <div className="flex gap-2"><Button type="submit" size="sm">Add to the card</Button><Button variant="ghost" size="sm" onClick={close}>Cancel</Button></div>
    </form>
  );
}

export default function CardSetup({ showToast }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [role, setRole] = useState('');
  const [drafts, setDrafts] = useState({}); // role -> kras being changed (not saved yet)
  const [newKra, setNewKra] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { const { data: d } = await api.get('/performance/cards', { skipCache: true }); setData(d); setError(''); setRole((old) => old || d.roles[0]?.role || ''); }
    catch (err) { setError(messageOf(err, 'Could not load the role cards.')); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const card = useMemo(() => data?.roles.find((r) => r.role === role) || data?.roles[0] || null, [data, role]);
  if (!data || !card) return error ? <p role="alert" className={alertBox}>{error}</p> : <p className="text-[13px] text-charcoal/55">Loading the role cards…</p>;

  const kras = drafts[card.role] || card.kras;
  const dirty = Boolean(drafts[card.role]) && !same(drafts[card.role], card.kras);
  const canEdit = card.canEdit;
  const setKras = (next) => setDrafts((old) => ({ ...old, [card.role]: typeof next === 'function' ? next(old[card.role] || card.kras) : next }));
  const patchKra = (id, patch) => setKras((list) => list.map((k) => (k.id === id ? { ...k, ...patch } : k)));
  const patchKpi = (kraId, kpiId, patch) => setKras((list) => list.map((k) => (k.id === kraId ? { ...k, kpis: k.kpis.map((x) => (x.id === kpiId ? { ...x, ...patch } : x)) } : k)));
  const used = new Set(kras.flatMap((k) => k.kpis).filter((k) => k.source === 'auto').map((k) => k.measure));
  const free = card.library.filter((m) => !used.has(m.key));
  const timed = new Set(card.library.filter((m) => m.timed).map((m) => m.key));
  const discard = () => setDrafts((old) => { const { [card.role]: gone, ...rest } = old; return rest; });

  const save = async () => {
    setBusy(true);
    try {
      const { data: d } = await api.put(`/performance/cards/${card.role}`, { kras });
      showToast(d.message); discard(); await load();
    } catch (err) { showToast(messageOf(err, 'Could not save the card. Try again.'), 'error'); }
    setBusy(false);
  };
  const addKra = (e) => { e.preventDefault(); const name = newKra.trim(); if (name.length < 2) return; setKras((list) => [...list, { id: newId(), name, weight: 1, kpis: [] }]); setNewKra(''); };
  const targets = kras.flatMap((k) => k.kpis).filter((k) => k.active !== false && k.scored !== false);
  const withTarget = targets.filter((k) => k.target !== null && k.target !== undefined && k.target !== '').length;

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Role" className="flex flex-wrap gap-1.5">
        {data.roles.map((r) => (
          <button key={r.role} type="button" role="tab" aria-selected={card.role === r.role} onClick={() => setRole(r.role)}
            className={`rounded-full border px-3.5 py-1.5 text-[12.5px] font-bold transition ${card.role === r.role ? 'border-charcoal bg-charcoal text-white' : 'border-cardline bg-white text-charcoal hover:bg-[#FBF7ED]'}`}>
            {r.label} · {r.people}{drafts[r.role] && !same(drafts[r.role], r.kras) ? ' · not saved' : ''}
          </button>
        ))}
      </div>

      <p className={noteBox}>
        {canEdit ? 'Change anything here and press “Save card”. ' : data.canEdit ? 'This is the card of your own role, so you can read it but not change it. The Admin changes it. ' : 'You can read the cards. The Admin, the Manager and HR change them. '}
        A KPI is scored only after it has a target: {withTarget} of {targets.length} scored KPIs of this card have one. An “in time” KPI counts work done within its “Time allowed” after the work came; a working day is a day the clinic is open. A change is used for this month and the months after it; months that are over stay as they were.
      </p>

      {kras.length === 0 && <p className="rounded-xl border border-[#E8DFCB] bg-white px-4 py-6 text-center text-[13px] text-charcoal/60">This role has no KRAs yet.{canEdit ? ' Add the first one below.' : ''}</p>}

      {kras.map((kra) => (
        <Section key={kra.id}>
          <div className="grid gap-x-3 gap-y-2 sm:grid-cols-[minmax(0,1fr)_96px_auto] sm:items-end">
            <div><label className={fieldLabel} htmlFor={`kra-${kra.id}`}>KRA (area of responsibility)</label><input id={`kra-${kra.id}`} disabled={!canEdit} required minLength={2} maxLength={80} value={kra.name} onChange={(e) => patchKra(kra.id, { name: e.target.value })} className={`${small} font-semibold`} /></div>
            <div><label className={fieldLabel} htmlFor={`kra-weight-${kra.id}`}>Weight</label><input id={`kra-weight-${kra.id}`} disabled={!canEdit} type="number" min={0} max={100} step="any" required value={kra.weight ?? 1} onChange={(e) => patchKra(kra.id, { weight: e.target.value === '' ? '' : Number(e.target.value) })} className={small} /></div>
            {canEdit && <Button variant="outline" size="sm" className="sm:mb-0.5" disabled={kra.kpis.length > 0} title={kra.kpis.length > 0 ? 'Remove its KPIs first' : ''} onClick={() => setKras((list) => list.filter((k) => k.id !== kra.id))}><Trash2 size={14} />Remove KRA</Button>}
          </div>
          {kra.kpis.length === 0
            ? <p className="mt-3 rounded-lg bg-[#FBF7ED] px-3 py-2.5 text-[12.5px] text-charcoal/70">No KPI under this KRA yet.</p>
            : <ul className="mt-3">{kra.kpis.map((kpi) => <KpiRow key={kpi.id} kpi={kpi} canEdit={canEdit} allow={kpi.source === 'auto' && timed.has(kpi.measure) ? data.allow || null : null} onChange={(patch) => patchKpi(kra.id, kpi.id, patch)} onRemove={() => patchKra(kra.id, { kpis: kra.kpis.filter((x) => x.id !== kpi.id) })} />)}</ul>}
          {canEdit && <AddKpi free={free} onAdd={(kpi) => patchKra(kra.id, { kpis: [...kra.kpis, kpi] })} />}
        </Section>
      ))}

      {canEdit && (
        <Section title="Add a KRA">
          <form onSubmit={addKra} className="flex flex-wrap items-end gap-2">
            <div className="min-w-[220px] flex-1"><label className={fieldLabel} htmlFor="new-kra">Name of the KRA for {card.label}</label><input id="new-kra" minLength={2} maxLength={80} required value={newKra} onChange={(e) => setNewKra(e.target.value)} placeholder="For example: Patient experience" className={small} /></div>
            <Button type="submit" variant="outline"><Plus size={14} />Add KRA</Button>
          </form>
        </Section>
      )}

      {canEdit && (
        <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-xl border border-[#E8DFCB] bg-white px-4 py-3 shadow-card">
          <Button disabled={!dirty || busy} onClick={save}>{busy ? 'Saving…' : `Save ${card.label} card`}</Button>
          {dirty && <Button variant="ghost" disabled={busy} onClick={discard}>Discard changes</Button>}
          <p className="text-[12px] text-charcoal/60">{dirty ? 'You have changes that are not saved.' : card.updatedAt ? `Last saved ${whenOf(card.updatedAt)} by ${card.updatedByName || 'someone'}.` : 'This is the first card, made from what the CRM counts. No target is set yet.'}</p>
        </div>
      )}

      {card.log.length > 0 && (
        <details className="rounded-xl border border-[#E8DFCB] bg-white px-4 py-3">
          <summary className="cursor-pointer text-[13px] font-bold text-charcoal">Changes to this card ({card.log.length} latest)</summary>
          <ul className="mt-2 space-y-1">{card.log.map((line, index) => (
            // eslint-disable-next-line react/no-array-index-key
            <li key={index} className="text-[12.5px] text-charcoal/75"><span className="font-semibold text-charcoal">{line.text}</span> · {line.byName}, {whenOf(line.at)}</li>
          ))}</ul>
        </details>
      )}
    </div>
  );
}
