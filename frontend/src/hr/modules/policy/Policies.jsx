import { useMemo, useState } from 'react';
import { Archive, ArchiveRestore, ChevronDown, FilePlus2, Pencil, Plus, Scale, Search } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { formatDay, todayDay } from '../../constants.js';
import { Empty, Field, Loading, Notice, PageHeader, Progress, Tabs, inputClass } from '../../components/HrUi.jsx';
import DeleteRecord from '../../components/DeleteRecord.jsx';
import { useLoad, useSaver, useTabParam } from './policyUi.js';

function PolicyForm({ form, setForm, categories, onClose, onSaved }) {
  const { busy, error, run } = useSaver();
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const mode = form.mode; // add | edit | version
  const save = (e) => {
    e.preventDefault();
    const body = { title: form.title, category: form.category, effectiveFrom: form.effectiveFrom, text: form.text };
    if (mode === 'add') body.version = form.version;
    if (mode === 'version') body.newVersion = form.newVersion;
    run(() => (mode === 'add' ? api.post('/hr/policy/policies', body) : api.patch(`/hr/policy/policies/${form.id}`, body)), onSaved);
  };
  return (
    <form onSubmit={save} className="space-y-4">
      {mode === 'version' && <Notice>A new version keeps the old text on record and asks everyone to acknowledge again.</Notice>}
      {mode === 'edit' && <Notice>Correcting the text keeps the acknowledgements. For a real change of rules, use "New version" instead.</Notice>}
      <Field label="Policy" required><input className={inputClass} required minLength={3} maxLength={120} value={form.title} onChange={set('title')} /></Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Category"><select className={inputClass} value={form.category} onChange={set('category')}>{categories.map((c) => <option key={c}>{c}</option>)}</select></Field>
        {mode === 'add' && <Field label="Version"><input className={inputClass} value={form.version} onChange={set('version')} placeholder="1.0" /></Field>}
        {mode === 'version' && <Field label="New version" required hint={`Now v${form.version}`}><input className={inputClass} required value={form.newVersion} onChange={set('newVersion')} /></Field>}
        <Field label="Effective from"><input className={inputClass} type="date" value={form.effectiveFrom || ''} onChange={set('effectiveFrom')} /></Field>
      </div>
      <Field label="Policy text" required><textarea className={`${inputClass} min-h-[200px]`} required minLength={10} maxLength={10000} value={form.text} onChange={set('text')} /></Field>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex justify-end gap-2 border-t border-cardline pt-4">
        <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" disabled={busy}>{busy ? 'Saving...' : mode === 'version' ? 'Publish new version' : 'Save policy'}</Button>
      </div>
    </form>
  );
}

function PolicyList({ data, reload }) {
  const [openId, setOpenId] = useState(null);
  const [form, setForm] = useState(null);
  const { busy, error, run } = useSaver();
  const bump = (v) => { const parts = String(v).split('.'); parts[parts.length - 1] = String(Number(parts[parts.length - 1] || 0) + 1); return parts.join('.'); };
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <p className="flex-1 text-[13px] text-charcoal/60">Starter policies in plain words. Edit them to your actual rules, and have an adviser review the legal ones (POSH, notice, data privacy).</p>
        {data.canEdit && <Button onClick={() => setForm({ mode: 'add', title: '', category: 'Conduct', version: '1.0', effectiveFrom: todayDay(), text: '' })}><Plus size={14} />Add policy</Button>}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {data.policies.map((p) => {
        const open = openId === p.id;
        const percent = p.total ? Math.round((p.acknowledged / p.total) * 100) : 0;
        return (
          <section key={p.id} className={`rounded-[14px] border border-[#E8DFCB] bg-white shadow-card ${p.isActive ? '' : 'opacity-60'}`}>
            <button type="button" aria-expanded={open} onClick={() => setOpenId(open ? null : p.id)} className="flex w-full flex-wrap items-center gap-2 px-4 py-3.5 text-left">
              <span className="min-w-0 flex-1 font-display text-[15px] font-bold text-charcoal">{p.title}</span>
              <Badge tone="default">{p.category}</Badge><Badge tone="teal">v{p.version}</Badge>
              {!p.isActive && <Badge tone="inactive">Archived</Badge>}
              <span className="text-xs text-charcoal/55">Acknowledged {p.acknowledged}/{p.total}</span>
              <ChevronDown size={16} className={`text-charcoal/40 transition ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            {open && (
              <div className="space-y-3 border-t border-[#F0E8D8] px-4 py-4">
                <p className="whitespace-pre-line text-sm leading-relaxed text-charcoal">{p.text}</p>
                <Progress percent={percent} />
                {p.pending.length > 0 && <p className="text-xs leading-relaxed text-charcoal/60"><b className="text-charcoal/75">Pending:</b> {p.pending.map((x) => x.name).join(', ')}</p>}
                <p className="text-xs text-charcoal/50">{p.effectiveFrom ? `Effective from ${formatDay(p.effectiveFrom)}. ` : ''}{p.updatedByName ? `Last changed by ${p.updatedByName}.` : ''}{p.versions.length ? ` Earlier versions: ${p.versions.map((v) => `v${v.version}`).join(', ')}.` : ''}</p>
                {data.canEdit && (
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => setForm({ mode: 'edit', ...p })}><Pencil size={13} />Edit text</Button>
                    <Button size="sm" variant="outline" onClick={() => setForm({ mode: 'version', ...p, newVersion: bump(p.version), effectiveFrom: todayDay() })}><FilePlus2 size={13} />New version</Button>
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => api.patch(`/hr/policy/policies/${p.id}`, { isActive: !p.isActive }), reload)}>{p.isActive ? <><Archive size={13} />Archive</> : <><ArchiveRestore size={13} />Use again</>}</Button>
                    <DeleteRecord kind="policy" id={p.id} name={p.title} onDeleted={reload} />
                  </div>
                )}
              </div>
            )}
          </section>
        );
      })}
      <Modal open={Boolean(form)} onClose={() => setForm(null)} title={form?.mode === 'add' ? 'Add a policy' : form?.mode === 'version' ? `New version: ${form?.title}` : `Edit: ${form?.title}`} className="max-w-2xl">
        {form && <PolicyForm form={form} setForm={setForm} categories={data.categories} onClose={() => setForm(null)} onSaved={() => { setForm(null); reload(); }} />}
      </Modal>
    </div>
  );
}

function AckGrid() {
  const { data, error, loading, setData } = useLoad('/hr/policy/policies/acks');
  const [query, setQuery] = useState('');
  const { busy, error: saveError, run } = useSaver();
  const rows = useMemo(() => (data?.people || []).filter((p) => `${p.name} ${p.department}`.toLowerCase().includes(query.trim().toLowerCase())), [data, query]);
  if (error) return <Notice tone="error">{error}</Notice>;
  if (loading) return <Loading />;
  if (!data.people.length) return <Empty>No working employees yet.</Empty>;
  const toggle = (person, policy, on) => run(() => api.post(`/hr/policy/policies/${policy.id}/acks`, { personId: person.id, acknowledged: on }), (body) => {
    setData((prev) => ({ ...prev, people: prev.people.map((p) => (p.id === person.id ? { ...p, acks: { ...p.acks, [policy.id]: body.date } } : p)) }));
  });
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-charcoal/60">Tick when the person has read and accepted the current version. A new version of a policy asks everyone again.</p>
      <label className="relative block max-w-sm"><Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-charcoal/40" /><input className={`${inputClass} pl-9`} type="search" placeholder="Search people" aria-label="Search people" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
      {saveError && <Notice tone="error">{saveError}</Notice>}
      <div className="overflow-x-auto rounded-xl border border-[#E8DFCB] bg-white">
        <table className="w-full text-left text-[13px]">
          <thead className="bg-offwhite-100/80 text-[11px] font-bold text-charcoal/60">
            <tr><th scope="col" className="sticky left-0 z-10 bg-offwhite-100 px-3 py-2.5">Employee</th>{data.policies.map((p) => <th key={p.id} scope="col" className="min-w-[92px] px-2 py-2.5 text-center font-semibold" title={`${p.title} v${p.version}`}>{p.title.split(' ').slice(0, 2).join(' ')}<span className="block font-normal text-charcoal/45">v{p.version}</span></th>)}</tr>
          </thead>
          <tbody className="divide-y divide-[#F0E8D8]">
            {rows.map((person) => (
              <tr key={person.id}>
                <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-2 text-left font-semibold text-charcoal">{person.name}<span className="block text-[11px] font-normal text-charcoal/50">{person.department}</span></th>
                {data.policies.map((p) => {
                  const date = person.acks[p.id];
                  return (
                    <td key={p.id} className="px-2 py-2 text-center">
                      <input type="checkbox" className="h-4 w-4 accent-teal-700" disabled={busy} checked={Boolean(date)} onChange={(e) => toggle(person, p, e.target.checked)} aria-label={`${person.name}: ${p.title}`} title={date ? `Acknowledged ${formatDay(date)}` : 'Not acknowledged'} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Policies: everyone in HR reads them and records who acknowledged each version.
export default function Policies() {
  const { data, error, loading, reload } = useLoad('/hr/policy/policies');
  const [tab, setTab] = useTabParam('pol');
  if (error) return <Notice tone="error">{error}</Notice>;
  if (loading) return <Loading>Loading policies...</Loading>;
  const pending = data.policies.filter((p) => p.isActive).reduce((sum, p) => sum + (p.total - p.acknowledged), 0);
  return (
    <div className="space-y-5">
      <PageHeader title="Policies" icon={Scale}>The clinic's rules in plain words, and who has acknowledged each one.</PageHeader>
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'pol', label: 'Policies', count: data.policies.filter((p) => p.isActive).length }, { key: 'acks', label: 'Acknowledgements', count: pending, alert: pending > 0 }]} />
      {tab === 'pol' ? <PolicyList data={data} reload={reload} /> : <AckGrid />}
    </div>
  );
}
