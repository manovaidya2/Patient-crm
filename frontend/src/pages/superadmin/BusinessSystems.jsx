import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, Eye, EyeOff, Layers, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import api from '../../api/axios.js';
import Button from '../../components/ui/Button.jsx';
import Modal from '../../components/ui/Modal.jsx';
import useBusinessSystems, { setBusinessSystems } from '../../hooks/useBusinessSystems.js';
import { keyFromName } from '../../constants/platform.js';
import { SYSTEM_MODULES, systemModule } from '../../systems/registry.js';
import { systemHomePath } from '../../components/superadmin/SystemTabs.jsx';
import OfficeNetworks from '../../hr/modules/attendance/OfficeNetworks.jsx';

const inputClass = 'w-full min-w-0 rounded-md border border-cardline bg-white px-3 py-2 text-sm text-charcoal outline-none focus:border-sage focus:ring-2 focus:ring-sage/15';
const when = (value) => (value ? new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');

// Super Admin settings: the business's systems. Each one is a tab on top of the Super Admin's sidebar; Operation (the
// current CRM) is built in. A new system starts empty and its pages are built afterwards.
export default function BusinessSystems() {
  const { systems, loaded, error: loadError, reload } = useBusinessSystems();
  const [form, setForm] = useState(null); // { id?, name, description }
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const added = systems.filter((system) => !system.builtIn);
  // Systems whose pages are built in code but that are not added here yet (so they have no tab and stay switched off).
  const readyToAdd = loaded ? Object.entries(SYSTEM_MODULES).filter(([key]) => !systems.some((system) => system.key === key)) : [];

  const call = async (request, done) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const { data } = await request();
      setBusinessSystems(data.systems);
      if (done) done(data);
      return true;
    } catch (err) {
      setError(err.response?.data?.message || 'The change could not be saved');
      return false;
    } finally { setBusy(false); }
  };

  const save = async (event) => {
    event.preventDefault();
    const body = { name: form.name, description: form.description };
    if (form.id) await call(() => api.patch(`/platform/systems/${form.id}`, body), () => { setForm(null); setNotice('System updated'); });
    else await call(() => api.post('/platform/systems', body), (data) => { setForm(null); setNotice(`${data.system.name} added. It now has a tab on top of the sidebar.`); });
  };
  const toggle = (system) => call(() => api.patch(`/platform/systems/${system.id}`, { isActive: !system.isActive }),
    () => setNotice(system.isActive
      ? `${system.name} is hidden (no tab)${systemModule(system.key) ? `, and switched off for its team until you show it again` : ''}`
      : `${system.name} has its tab again${systemModule(system.key) ? ' and is switched on for its team' : ''}`));
  const move = (index, step) => {
    const ids = added.map((system) => system.id);
    [ids[index], ids[index + step]] = [ids[index + step], ids[index]];
    call(() => api.put('/platform/systems/order', { ids }));
  };
  const remove = () => call(() => api.delete(`/platform/systems/${removing.id}`), () => { setNotice(`${removing.name} removed`); setRemoving(null); });

  const codeName = form && !form.id ? keyFromName(form.name) : '';

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-charcoal/55">Super Admin settings</p>
          <h1 className="flex items-center gap-3 font-display text-2xl font-bold text-charcoal"><Layers size={20} aria-hidden="true" />Business Systems</h1>
          <p className="mt-1 max-w-2xl text-sm text-charcoal/60">Each system is a tab on top of your sidebar. Operation is the current CRM. Add the business's other systems (Marketing, Sales, Finance ...) here; their pages are built afterwards.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={reload} disabled={busy}><RefreshCw size={15} />Refresh</Button>
          <Button onClick={() => { setError(''); setNotice(''); setForm({ name: '', description: '' }); }} disabled={busy}><Plus size={15} />Add system</Button>
        </div>
      </div>

      {(error || loadError) && <p className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]" role="alert">{error || loadError}</p>}
      {notice && <p className="rounded-lg bg-sage/10 px-3.5 py-3 text-sm text-charcoal" role="status">{notice}</p>}

      {readyToAdd.map(([key, module]) => (
        <div key={key} className="flex flex-col gap-3 rounded-xl border border-[#D8E3DC] bg-[#EFF4F0] px-4 py-3.5 sm:flex-row sm:items-center">
          <p className="min-w-0 flex-1 text-sm text-charcoal"><strong>{module.name}</strong> is built and ready. {module.onBeforeAdded ? 'It is already working for its team. Add it to give it a tab on top of your sidebar.' : 'Add it to give it a tab and switch it on for its team.'} You stay in control: hide it here any time to switch it off.</p>
          <Button disabled={busy} onClick={() => call(() => api.post('/platform/systems', { name: module.name, description: module.description || '' }), (data) => setNotice(`${data.system.name} added. It now has a tab on top of the sidebar.`))}><Plus size={15} />Add {module.name}</Button>
        </div>
      ))}

      <ul className="divide-y divide-cardline overflow-hidden rounded-xl border border-cardline bg-white">
        {systems.map((system) => {
          const index = added.findIndex((s) => s.id === system.id);
          const built = system.builtIn || Boolean(systemModule(system.key));
          return (
            <li key={system.key} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-start">
              <div className="flex shrink-0 gap-1 sm:flex-col">
                {!system.builtIn && <>
                  <button type="button" className="rounded-md border border-cardline p-1.5 text-charcoal/70 hover:bg-offwhite-200 disabled:opacity-30" disabled={busy || index === 0} onClick={() => move(index, -1)} aria-label={`Move ${system.name} up`} title="Move up"><ArrowUp size={14} /></button>
                  <button type="button" className="rounded-md border border-cardline p-1.5 text-charcoal/70 hover:bg-offwhite-200 disabled:opacity-30" disabled={busy || index === added.length - 1} onClick={() => move(index, 1)} aria-label={`Move ${system.name} down`} title="Move down"><ArrowDown size={14} /></button>
                </>}
                {system.builtIn && <span className="hidden w-[30px] sm:block" aria-hidden="true" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-semibold text-charcoal">
                  {system.name}
                  {system.builtIn && <span className="rounded-full bg-sage/15 px-2 py-0.5 text-[11px] font-semibold text-charcoal/75">Built in</span>}
                  {!system.isActive && <span className="rounded-full bg-charcoal/10 px-2 py-0.5 text-[11px] font-semibold text-charcoal/70">Hidden</span>}
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${built ? 'bg-teal-700/10 text-teal-800' : 'bg-[#D9B66F]/25 text-charcoal/75'}`}>{built ? 'Pages built' : 'Pages not built yet'}</span>
                </p>
                {system.description && <p className="mt-1 text-sm text-charcoal/65">{system.description}</p>}
                <p className="mt-1 text-xs text-charcoal/50">Code name: <code className="rounded bg-offwhite-200 px-1">{system.key}</code>{system.createdByName && ` · added by ${system.createdByName} on ${when(system.createdAt)}`}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link to={systemHomePath(system.key)}><Button size="sm" variant="outline">Open</Button></Link>
                {!system.builtIn && <>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => { setError(''); setNotice(''); setForm({ id: system.id, name: system.name, description: system.description }); }}><Pencil size={13} />Edit</Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => toggle(system)}>{system.isActive ? <><EyeOff size={13} />Hide</> : <><Eye size={13} />Show</>}</Button>
                  <Button size="sm" variant="danger" disabled={busy} onClick={() => setRemoving(system)}><Trash2 size={13} />Remove</Button>
                </>}
              </div>
            </li>
          );
        })}
        {loaded && added.length === 0 && <li className="px-4 py-4 text-sm text-charcoal/60">No other system yet. Use "Add system" to add Marketing, Sales and the others.</li>}
      </ul>

      {/* Office WiFi for Start day / End day of every staff login (asked 2026-12-17: the Super Admin's setting). */}
      <OfficeNetworks />

      <Modal open={Boolean(form)} onClose={() => !busy && setForm(null)} title={form?.id ? 'Edit system' : 'Add a business system'}>
        {form && (
          <form onSubmit={save} className="space-y-4">
            <label className="block space-y-1 text-sm font-medium text-charcoal">
              <span>Name</span>
              <input className={inputClass} required minLength={2} maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Marketing" autoFocus />
              {!form.id && <span className="block text-[11px] font-normal text-charcoal/55">{codeName ? <>Code name: <code>{codeName}</code> (used when its pages are built; it does not change later)</> : 'Use English letters (A-Z) in the name'}</span>}
            </label>
            <label className="block space-y-1 text-sm font-medium text-charcoal">
              <span>Description <span className="font-normal text-charcoal/50">(optional)</span></span>
              <textarea className={`${inputClass} min-h-[80px]`} maxLength={300} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What this system covers" />
            </label>
            {error && <p className="text-sm text-[#8C3B2E]" role="alert">{error}</p>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => setForm(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy || form.name.trim().length < 2}>{busy ? 'Saving...' : form.id ? 'Save' : 'Add system'}</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(removing)} onClose={() => !busy && setRemoving(null)} title="Remove system">
        {removing && (
          <div className="space-y-5">
            <p className="text-sm text-charcoal">Remove <strong>{removing.name}</strong> and its tab? Its pages are not built and it holds no records, so nothing else is deleted. To keep it for later, use Hide instead.</p>
            {error && <p className="text-sm text-[#8C3B2E]" role="alert">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setRemoving(null)} disabled={busy}>Back</Button>
              <Button variant="danger" onClick={remove} disabled={busy}><Trash2 size={15} />{busy ? 'Removing...' : 'Remove'}</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
