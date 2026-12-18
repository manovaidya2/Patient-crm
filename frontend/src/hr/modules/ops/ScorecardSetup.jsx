import { useEffect, useState } from 'react';
import { Pencil, Plus, Power } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { errorText } from '../../useHr.js';
import { Field, Loading, Notice, Panel, inputClass } from '../../components/HrUi.jsx';
import { useLoad } from './opsUi.jsx';

// Only the HR role has a checklist and a scorecard (the HR Admin reads them).
const LEVEL = { staff: 'HR' };
const PER = { d: 'Day', w: 'Week', m: 'Month' };

// KRAs and KPIs of the HR team (per level), and how the overall score is made. Switched off instead of deleted.
export default function ScorecardSetup() {
  const { data, error, setData } = useLoad('/hr/ops/scorecard/setup');
  const [level, setLevel] = useState('staff');
  const [form, setForm] = useState(null); // { kind: 'kra' | 'kpi', ... }
  const [weights, setWeights] = useState(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => { if (data && !weights) setWeights({ wChecklist: data.config.wChecklist, wKpi: data.config.wKpi, scoreFrom: data.config.scoreFrom }); }, [data, weights]);
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading />;

  const kras = data.kras.filter((k) => k.level === level);
  const sourceName = (key) => (key === 'manual' ? 'Manual entry' : data.sources.find((s) => s.key === key)?.name || key);
  const save = async (path, body, id) => {
    setBusy(true); setFormError('');
    try { const { data: next } = id ? await api.patch(`${path}/${id}`, body) : await api.post(path, body); setData({ ...data, ...next }); setForm(null); } catch (err) { setFormError(errorText(err)); } finally { setBusy(false); }
  };
  const saveWeights = async (event) => {
    event.preventDefault(); setBusy(true); setFormError(''); setNotice('');
    try { const { data: r } = await api.put('/hr/ops/config', weights); setData({ ...data, config: r.config }); setNotice('Saved.'); } catch (err) { setFormError(errorText(err)); } finally { setBusy(false); }
  };
  const submit = (event) => {
    event.preventDefault();
    const { kind, id, ...body } = form;
    save(kind === 'kra' ? '/hr/ops/scorecard/kras' : '/hr/ops/scorecard/kpis', kind === 'kra' && !id ? { ...body, level } : body, id);
  };
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  const total = kras.filter((k) => k.active).reduce((a, k) => a + Number(k.weight || 0), 0);

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="How scoring works" hint="Overall = KPI attainment × weight + checklist discipline × weight. KPIs without data are left out, never counted as zero.">
          {weights && (
            <form onSubmit={saveWeights} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Checklist weight (%)"><input className={inputClass} type="number" min={0} max={100} value={weights.wChecklist} onChange={(event) => setWeights({ ...weights, wChecklist: event.target.value })} /></Field>
                <Field label="KPI weight (%)"><input className={inputClass} type="number" min={0} max={100} value={weights.wKpi} onChange={(event) => setWeights({ ...weights, wKpi: event.target.value })} /></Field>
                <Field label="Scoring counts from"><input className={inputClass} type="date" value={weights.scoreFrom || ''} onChange={(event) => setWeights({ ...weights, scoreFrom: event.target.value })} /></Field>
              </div>
              {notice && <Notice tone="good">{notice}</Notice>}
              <div className="flex justify-end"><Button type="submit" size="sm" disabled={busy}>Save</Button></div>
            </form>
          )}
        </Panel>
        <Panel title="Whose KRAs" hint={`${kras.length} KRAs. Weights of the ones in use total ${total}% (re-balanced automatically).`}>
          <div className="flex gap-1.5" role="tablist">
            {Object.entries(LEVEL).map(([key, name]) => <button key={key} type="button" role="tab" aria-selected={level === key} onClick={() => setLevel(key)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${level === key ? 'border-teal-700 bg-teal-700 text-white' : 'border-cardline bg-white text-charcoal/75'}`}>{name}</button>)}
          </div>
          <Button size="sm" variant="outline" className="mt-3" onClick={() => { setFormError(''); setForm({ kind: 'kra', name: '', weight: '20' }); }}><Plus size={13} />Add KRA</Button>
        </Panel>
      </div>
      {formError && !form && <Notice tone="error">{formError}</Notice>}

      {kras.map((kra) => (
        <Panel key={kra.id} title={`${kra.name}${kra.active ? '' : ' (switched off)'}`} hint={`Weight ${kra.weight}%`}
          action={<span className="flex gap-1">
            <button type="button" className="rounded-md p-1.5 text-charcoal/55 hover:bg-offwhite-200" aria-label="Edit KRA" title="Edit" onClick={() => { setFormError(''); setForm({ kind: 'kra', id: kra.id, name: kra.name, weight: String(kra.weight) }); }}><Pencil size={14} /></button>
            <button type="button" className="rounded-md p-1.5 text-charcoal/55 hover:bg-offwhite-200" aria-label={kra.active ? 'Switch off' : 'Switch on'} title={kra.active ? 'Switch off' : 'Switch on'} disabled={busy} onClick={() => save('/hr/ops/scorecard/kras', { active: !kra.active }, kra.id)}><Power size={14} /></button>
          </span>}>
          <ul className="divide-y divide-[#F0E8D8]">
            {data.kpis.filter((k) => k.kra === kra.id).map((k) => (
              <li key={k.id} className={`flex items-start gap-3 py-2 text-[13px] ${k.active ? '' : 'opacity-55'}`}>
                <span className="min-w-0 flex-1">
                  <span className="font-semibold text-charcoal">{k.name}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-charcoal/55">
                    <Badge tone={k.source === 'manual' ? 'amber' : 'teal'}>{sourceName(k.source)}</Badge>
                    {k.kind === 'sum' ? 'Total' : 'Average'} · {k.dir === 'down' ? 'lower is better' : 'higher is better'} · target {k.target}{k.unit === '%' ? '%' : ` ${k.unit}`} per {PER[k.per].toLowerCase()} · weight {k.weight}
                    {!k.active && <Badge tone="inactive">Switched off</Badge>}
                  </span>
                </span>
                <button type="button" className="rounded-md p-1.5 text-charcoal/55 hover:bg-offwhite-200" aria-label="Edit KPI" title="Edit" onClick={() => { setFormError(''); setForm({ kind: 'kpi', id: k.id, kra: k.kra, name: k.name, source: k.source, kind_: k.kind, dir: k.dir, target: String(k.target), per: k.per, unit: k.unit, weight: String(k.weight) }); }}><Pencil size={14} /></button>
                <button type="button" className="rounded-md p-1.5 text-charcoal/55 hover:bg-offwhite-200" aria-label={k.active ? 'Switch off' : 'Switch on'} title={k.active ? 'Switch off' : 'Switch on'} disabled={busy} onClick={() => save('/hr/ops/scorecard/kpis', { active: !k.active }, k.id)}><Power size={14} /></button>
              </li>
            ))}
          </ul>
          <Button size="sm" variant="outline" className="mt-3" onClick={() => { setFormError(''); setForm({ kind: 'kpi', kra: kra.id, name: '', source: 'manual', kind_: 'avg', dir: 'up', target: '', per: 'd', unit: '', weight: '1' }); }}><Plus size={13} />Add KPI</Button>
        </Panel>
      ))}

      <Modal open={Boolean(form)} onClose={() => !busy && setForm(null)} title={form ? `${form.id ? 'Edit' : 'Add'} ${form.kind === 'kra' ? 'KRA' : 'KPI'}` : ''}>
        {form && (
          <form className="space-y-4" onSubmit={(event) => {
            if (form.kind === 'kpi') { event.preventDefault(); const { kind, id, kind_, ...rest } = form; save('/hr/ops/scorecard/kpis', { ...rest, kind: kind_ }, id); return; }
            submit(event);
          }}>
            <Field label="Name" required><input className={inputClass} required maxLength={120} value={form.name} onChange={set('name')} autoFocus /></Field>
            {form.kind === 'kra' ? (
              <Field label="Weight (%)"><input className={inputClass} type="number" min={0} max={100} value={form.weight} onChange={set('weight')} /></Field>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="KRA"><select className={inputClass} value={form.kra} onChange={set('kra')}>{data.kras.filter((k) => k.level === level).map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></Field>
                <Field label="Value comes from"><select className={inputClass} value={form.source} onChange={(event) => { const s = data.sources.find((x) => x.key === event.target.value); setForm({ ...form, source: event.target.value, ...(s ? { kind_: s.kind, dir: s.dir, unit: s.unit } : {}) }); }}>
                  <option value="manual">Manual entry</option>{data.sources.map((s) => <option key={s.key} value={s.key}>Auto: {s.name}</option>)}
                </select></Field>
                <Field label="Kind"><select className={inputClass} value={form.kind_} onChange={set('kind_')}><option value="avg">Average</option><option value="sum">Total</option></select></Field>
                <Field label="Better"><select className={inputClass} value={form.dir} onChange={set('dir')}><option value="up">Higher</option><option value="down">Lower</option></select></Field>
                <Field label="Target" required><input className={inputClass} type="number" min={0} step="any" required value={form.target} onChange={set('target')} /></Field>
                <Field label="Per"><select className={inputClass} value={form.per} onChange={set('per')}>{Object.entries(PER).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
                <Field label="Unit"><input className={inputClass} maxLength={20} value={form.unit} onChange={set('unit')} placeholder="%, calls, days" /></Field>
                <Field label="Weight (0 to 10)"><input className={inputClass} type="number" min={0} max={10} step="any" value={form.weight} onChange={set('weight')} /></Field>
              </div>
            )}
            {formError && <Notice tone="error">{formError}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4"><Button variant="outline" onClick={() => setForm(null)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save'}</Button></div>
          </form>
        )}
      </Modal>
    </div>
  );
}
