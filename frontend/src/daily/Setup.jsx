// Daily reports setup (Admin / Manager): the report times, the closed days, and each team's routine items.
import { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import api from '../api/axios.js';
import Badge from '../components/ui/Badge.jsx';
import Button from '../components/ui/Button.jsx';
import { Section } from '../components/ui/Layout.jsx';
import { messageOf } from './shared.jsx';

const field = 'rounded-lg border border-cardline bg-white px-2.5 py-2 text-[13px] text-charcoal focus:border-sage focus:outline-none focus:ring-2 focus:ring-sage/20';
const labelText = 'mb-1 block text-[12px] font-semibold text-charcoal';
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const iconButton = 'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-cardline bg-white text-charcoal transition hover:bg-[#FBF7ED] disabled:cursor-not-allowed disabled:opacity-40';

// The times of the day's reports and the closed days.
function Times({ settings, onSaved, showToast }) {
  const [slots, setSlots] = useState(settings.slots);
  const [eod, setEod] = useState(settings.eod);
  const [weeklyOff, setWeeklyOff] = useState(settings.weeklyOff);
  const [busy, setBusy] = useState(false);
  const setSlot = (index, patch) => setSlots((old) => old.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { const { data } = await api.put('/daily/setup/settings', { slots, eod, weeklyOff }); showToast(data.message); setSlots(data.settings.slots); setEod(data.settings.eod); setWeeklyOff(data.settings.weeklyOff); onSaved(data.settings); }
    catch (err) { showToast(messageOf(err, 'Could not save the times. Try again.'), 'error'); }
    setBusy(false);
  };
  return (
    <Section title="Report times">
      <form onSubmit={save} className="space-y-4">
        <div>
          <p className="mb-2 text-[12.5px] text-charcoal/65">Reports the system takes by itself during the day. Nobody has to send these.</p>
          <ul className="space-y-2">
            {slots.map((slot, index) => (
              // eslint-disable-next-line react/no-array-index-key
              <li key={index} className="flex flex-wrap items-end gap-2">
                <div className="min-w-[160px] flex-1"><label className={labelText} htmlFor={`slot-label-${index}`}>Name</label><input id={`slot-label-${index}`} required maxLength={60} value={slot.label} onChange={(e) => setSlot(index, { label: e.target.value })} className={`${field} w-full`} /></div>
                <div><label className={labelText} htmlFor={`slot-time-${index}`}>Time</label><input id={`slot-time-${index}`} type="time" required value={slot.time} onChange={(e) => setSlot(index, { time: e.target.value })} className={field} /></div>
                <button type="button" aria-label={`Remove ${slot.label || 'this report'}`} onClick={() => setSlots((old) => old.filter((_, i) => i !== index))} className={`${iconButton} mb-0.5`}><Trash2 size={14} /></button>
              </li>
            ))}
          </ul>
          {slots.length < 4 && <Button variant="ghost" size="sm" className="mt-2" onClick={() => setSlots((old) => [...old, { key: '', label: '', time: '' }])}><Plus size={14} />Add a report time</Button>}
        </div>
        <div className="flex flex-wrap gap-3">
          <div><label className={labelText} htmlFor="eod-time">End-of-day report due by</label><input id="eod-time" type="time" required value={eod.time} onChange={(e) => setEod((old) => ({ ...old, time: e.target.value }))} className={field} /></div>
          <div><label className={labelText} htmlFor="eod-grace">Extra minutes before it counts as late</label><input id="eod-grace" type="number" min={0} max={600} required value={eod.graceMinutes} onChange={(e) => setEod((old) => ({ ...old, graceMinutes: e.target.value }))} className={`${field} w-28`} /></div>
        </div>
        <fieldset>
          <legend className={labelText}>Closed days (no reports are asked)</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
            {WEEKDAYS.map((name, index) => (
              <label key={name} className="inline-flex items-center gap-1.5 text-[13px] text-charcoal">
                <input type="checkbox" checked={weeklyOff.includes(index)} onChange={(e) => setWeeklyOff((old) => (e.target.checked ? [...old, index] : old.filter((d) => d !== index)))} className="h-4 w-4 accent-[#657B6C]" />{name}
              </label>
            ))}
          </div>
          <p className="mt-1.5 text-[11.5px] text-charcoal/55">A person whose own weekly off is set in HR (Employees, “Weekly off”) follows that day instead: they report on the closed day and are off on their own day.</p>
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save times'}</Button>
          <p className="text-[11.5px] text-charcoal/55">All times are India time. Reports already taken are not changed.</p>
        </div>
      </form>
    </Section>
  );
}

// One routine item of a team: move, rename, switch on or off.
function ItemRow({ item, first, last, onPatch }) {
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(item.label);
  const [hint, setHint] = useState(item.hint || '');
  const save = async (e) => { e.preventDefault(); if (await onPatch(item, { label, hint })) setEditing(false); };
  return (
    <li className="py-2.5">
      <div className="flex items-center gap-2">
        <button type="button" aria-label={`Move up: ${item.label}`} disabled={first} onClick={() => onPatch(item, { move: -1 })} className={iconButton}><ArrowUp size={14} /></button>
        <button type="button" aria-label={`Move down: ${item.label}`} disabled={last} onClick={() => onPatch(item, { move: 1 })} className={iconButton}><ArrowDown size={14} /></button>
        <div className="min-w-0 flex-1">
          <p className={`text-[13.5px] font-semibold ${item.isActive ? 'text-charcoal' : 'text-charcoal/45 line-through'}`}>{item.label}</p>
          {item.hint && <p className="text-[11.5px] text-charcoal/55">{item.hint}</p>}
        </div>
        <Badge tone="default">{item.kind === 'count' ? 'Number' : 'Tick'}</Badge>
        <Button variant="ghost" size="sm" onClick={() => { setLabel(item.label); setHint(item.hint || ''); setEditing((v) => !v); }}>Edit</Button>
        <Button variant="outline" size="sm" onClick={() => onPatch(item, { isActive: !item.isActive })}>{item.isActive ? 'Switch off' : 'Switch on'}</Button>
      </div>
      {editing && (
        <form onSubmit={save} className="mt-2 flex flex-wrap items-end gap-2">
          <div className="min-w-[180px] flex-1"><label className={labelText} htmlFor={`item-label-${item.id}`}>Name</label><input id={`item-label-${item.id}`} required minLength={3} maxLength={160} value={label} onChange={(e) => setLabel(e.target.value)} className={`${field} w-full`} /></div>
          <div className="min-w-[180px] flex-1"><label className={labelText} htmlFor={`item-hint-${item.id}`}>Small help line (optional)</label><input id={`item-hint-${item.id}`} maxLength={300} value={hint} onChange={(e) => setHint(e.target.value)} className={`${field} w-full`} /></div>
          <Button type="submit" size="sm">Save</Button>
          <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>Cancel</Button>
        </form>
      )}
    </li>
  );
}

export default function Setup({ showToast }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [role, setRole] = useState('');
  const [form, setForm] = useState({ label: '', kind: 'tick', hint: '' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { const { data: d } = await api.get('/daily/setup', { skipCache: true }); setData(d); setError(''); setRole((old) => old || d.roles[0]?.role || ''); }
    catch (err) { setError(messageOf(err, 'Could not load the setup.')); }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!data) return error ? <p role="alert" className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-[13px] font-medium text-[#9F1D1D]">{error}</p> : <p className="text-[13px] text-charcoal/55">Loading the setup…</p>;
  const team = data.roles.find((r) => r.role === role) || data.roles[0];

  const patch = async (item, body) => {
    try { await api.patch(`/daily/setup/items/${item.id}`, body); await load(); return true; }
    catch (err) { showToast(messageOf(err, 'Could not save the item. Try again.'), 'error'); return false; }
  };
  const add = async (body) => {
    setBusy(true);
    try { const { data: d } = await api.post('/daily/setup/items', { role: team.role, ...body }); showToast(d.message); setForm({ label: '', kind: 'tick', hint: '' }); await load(); }
    catch (err) { showToast(messageOf(err, 'Could not add the item. Try again.'), 'error'); }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <Times settings={data.settings} onSaved={(settings) => setData((old) => ({ ...old, settings }))} showToast={showToast} />

      <Section title="Work outside the CRM (routine items)">
        <p className="mb-3 text-[12.5px] text-charcoal/65">Work the CRM cannot see, like paper files or phone calls from a personal phone. Each person of the team ticks these on their “My work today” page, and they go in the report.</p>
        <div role="tablist" aria-label="Team" className="mb-3 flex flex-wrap gap-1.5">
          {data.roles.map((r) => (
            <button key={r.role} type="button" role="tab" aria-selected={team.role === r.role} onClick={() => setRole(r.role)}
              className={`rounded-full border px-3.5 py-1.5 text-[12.5px] font-bold transition ${team.role === r.role ? 'border-charcoal bg-charcoal text-white' : 'border-cardline bg-white text-charcoal hover:bg-[#FBF7ED]'}`}>{r.label} · {r.items.filter((i) => i.isActive).length}</button>
          ))}
        </div>

        {team.items.length === 0
          ? <p className="rounded-lg bg-[#FBF7ED] px-3 py-3 text-[13px] text-charcoal/70">This team has no routine items yet. Add the first one below.</p>
          : <ul className="divide-y divide-[#F1E9D8]">{team.items.map((item, index) => <ItemRow key={item.id} item={item} first={index === 0} last={index === team.items.length - 1} onPatch={patch} />)}</ul>}

        {team.suggested.length > 0 && (
          <div className="mt-3 rounded-lg border border-dashed border-cardline px-3 py-2.5">
            <p className="text-[12.5px] text-charcoal"><span className="font-semibold">Suggested for this team:</span> {team.suggested.map((s) => s.label).join(' · ')}</p>
            <Button variant="outline" size="sm" className="mt-2" disabled={busy} onClick={() => add({ suggested: true })}><Plus size={14} />Add these {team.suggested.length}</Button>
          </div>
        )}

        <form onSubmit={(e) => { e.preventDefault(); add(form); }} className="mt-4 flex flex-wrap items-end gap-2 border-t border-[#F1E9D8] pt-4">
          <div className="min-w-[200px] flex-[2]"><label className={labelText} htmlFor="new-item-label">New item for {team.label}</label><input id="new-item-label" required minLength={3} maxLength={160} value={form.label} onChange={(e) => setForm((old) => ({ ...old, label: e.target.value }))} placeholder="For example: Paper files put back" className={`${field} w-full`} /></div>
          <div><label className={labelText} htmlFor="new-item-kind">The person enters</label>
            <select id="new-item-kind" value={form.kind} onChange={(e) => setForm((old) => ({ ...old, kind: e.target.value }))} className={field}><option value="tick">A tick (done or not)</option><option value="count">A number (how many)</option></select></div>
          <div className="min-w-[180px] flex-1"><label className={labelText} htmlFor="new-item-hint">Small help line (optional)</label><input id="new-item-hint" maxLength={300} value={form.hint} onChange={(e) => setForm((old) => ({ ...old, hint: e.target.value }))} className={`${field} w-full`} /></div>
          <Button type="submit" disabled={busy}><Plus size={14} />Add item</Button>
        </form>
        <p className="mt-2 text-[11.5px] text-charcoal/55">An item is switched off, not deleted, so old reports keep what was entered. Tick or number is chosen once and cannot be changed later.</p>
      </Section>
    </div>
  );
}
