import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Clock, MoreVertical, Pause, Play, Plus, RefreshCw, Search, Trash2, Users } from 'lucide-react';
import api from '../api/axios.js';
import useLiveEvent from '../api/useLiveEvent.js';
import Button from '../components/ui/Button.jsx';
import Modal from '../components/ui/Modal.jsx';
import AddMetaForms from './AddMetaForms.jsx';
import MetaCampaigns from './MetaCampaigns.jsx';
import { FormStatusPill, PURPOSES, PurposePill, ago, dateOnly, dateTime, inputClass, number, platformLabel, plural, purposeLabel } from './metaParts.jsx';

// Super Admin > Integrations > Meta. Every lead form of the Pages and every campaign and ad of the ad account show
// here. The lead forms that are added bring their leads into the CRM, live. Each added form says what it is for
// (Sales, Hiring, Other); its leads can be paused, synced for chosen days, or the form removed.
const errorOf = (err, fallback) => err.response?.data?.message || fallback;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
// A day in Indian time as "2026-12-23", `daysBack` days before today.
export const istDay = (daysBack = 0, now = Date.now()) => new Date(now + IST_OFFSET_MS - daysBack * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

// What a "Sync leads" run brought, in words.
export const syncResult = (run) => {
  if (!run) return '';
  if (!run.ok) return `The sync did not finish. ${run.error || ''}`.trim();
  const { found = 0, leads = 0 } = run.counts || {};
  const line = found === 0 ? 'Sync finished: Meta has no lead for these days.' : `Sync finished: Meta has ${plural(found, 'lead')} for these days. ${leads === 0 ? 'All of them were already in the CRM.' : `${plural(leads, 'lead')} ${leads === 1 ? 'is' : 'are'} new in the CRM.`}`;
  return [line, ...(run.notes || [])].join(' ');
};

// "Live: new leads are checked every minute. Last checked 23 Dec 2026, 2:10 pm."
export function FetchLine({ sync, onFetch, disabled }) {
  if (!sync) return null;
  if (sync.running) return <p className="text-sm text-charcoal/70" role="status">{sync.running === 'range' ? 'Syncing leads from Meta now...' : 'Fetching from Meta now...'}</p>;
  const { leads, forms } = sync;
  const failed = [leads, forms].find((run) => run && !run.ok);
  const notes = [...(leads?.notes || []), ...(forms?.notes || [])];
  const checkedAt = sync.leadsCheckedAt || (leads?.ok ? leads.finishedAt : null);
  return (
    <div className="space-y-1.5 text-sm">
      {!failed && !sync.restingUntil && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-charcoal/70">
          <span className="inline-flex items-center gap-1.5 font-semibold text-teal-800"><span className="h-2 w-2 rounded-full bg-teal-600" aria-hidden="true" />Live</span>
          New leads are checked every minute and show here by themselves.{checkedAt ? ` Last checked ${dateTime(checkedAt)}.` : ''}
          {onFetch && <button type="button" onClick={onFetch} disabled={disabled} className="inline-flex items-center gap-1 font-semibold text-teal-800 hover:underline disabled:opacity-50"><RefreshCw size={12} />Check now</button>}
        </p>
      )}
      {sync.restingUntil && <p className="rounded-lg bg-[#D9B66F]/20 px-3.5 py-2.5 text-charcoal" role="status">Meta asked the CRM to slow down, so it waits until {dateTime(sync.restingUntil)} before it asks again.{onFetch && <> <button type="button" onClick={onFetch} disabled={disabled} className="font-semibold text-teal-800 hover:underline disabled:opacity-50">Check now</button></>}</p>}
      {failed && <p className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-2.5 text-[#8C3B2E]" role="alert">The last fetch ({dateTime(failed.finishedAt)}) did not finish. {failed.error}{onFetch && <> <button type="button" onClick={onFetch} disabled={disabled} className="font-semibold underline disabled:opacity-50">Try again</button></>}</p>}
      {notes.length > 0 && <ul className="space-y-0.5 text-[12.5px] text-charcoal/60">{notes.map((note) => <li key={note}>{note}</li>)}</ul>}
    </div>
  );
}

// The "more" menu of a form.
function CardMenu({ label, items, disabled }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (event) => { if (!box.current?.contains(event.target)) setOpen(false); };
    const key = (event) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', key); };
  }, [open]);
  return (
    <div className="relative" ref={box}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={label} disabled={disabled} onClick={() => setOpen((value) => !value)} className="rounded-md border border-cardline bg-white p-2 text-charcoal/70 hover:bg-offwhite-200 disabled:opacity-50"><MoreVertical size={16} /></button>
      {open && (
        <div role="menu" className="absolute right-0 z-20 mt-1 w-48 overflow-hidden rounded-lg border border-cardline bg-white py-1 shadow-lg">
          {items.map((item) => (
            <button key={item.label} type="button" role="menuitem" onClick={() => { setOpen(false); item.onClick(); }} className={`flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-sm hover:bg-offwhite-200 ${item.danger ? 'text-[#8C3B2E]' : 'text-charcoal'}`}>{item.icon}{item.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

export function FormCard({ form, busy, onView, onPurpose, onLeads, onSync, onRemove }) {
  const paused = !form.leadsOn;
  return (
    <li className="rounded-xl border border-cardline bg-white px-4 py-4 sm:px-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1">
          <button type="button" onClick={() => onView(form)} className="break-words text-left text-lg font-semibold leading-snug text-teal-800 hover:underline">{form.name || form.id}</button>
          <p className="mt-0.5 break-words text-sm text-charcoal/65">{form.pageName || 'Facebook Page'}</p>
          <p className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[13px] text-charcoal/70">
            <span className="inline-flex items-center gap-1.5" title={form.addedAt ? `Added on ${dateTime(form.addedAt)}${form.addedByName ? ` by ${form.addedByName}` : ''}` : undefined}><CalendarDays size={14} className="text-charcoal/45" aria-hidden="true" />Added {ago(form.addedAt) || '-'}</span>
            <span className="inline-flex items-center gap-1.5"><Users size={14} className="text-charcoal/45" aria-hidden="true" /><strong className="font-semibold text-charcoal">{number(form.leads)}</strong> {form.leads === 1 ? 'lead' : 'leads'}</span>
            <span className="inline-flex items-center gap-1.5" title={form.lastLeadAt ? dateTime(form.lastLeadAt) : undefined}><Clock size={14} className="text-charcoal/45" aria-hidden="true" />Last lead: {form.lastLeadAt ? ago(form.lastLeadAt) : 'none yet'}</span>
          </p>
          {(paused || form.gone || form.pageOff || form.status !== 'ACTIVE') && (
            <p className="mt-2 flex flex-wrap items-center gap-1.5">
              {paused && <span className="inline-block rounded-full bg-[#D9B66F]/30 px-2 py-0.5 text-[11px] font-semibold text-charcoal">Leads paused</span>}
              <FormStatusPill status={form.gone ? 'DELETED' : form.status} />
              {form.pageOff && <span className="text-[12.5px] text-[#8C3B2E]">Its Page is not ticked on the Integrations page, so no lead is fetched.</span>}
            </p>
          )}
          {!paused && form.leadsNote && <p className="mt-2 text-[12.5px] text-[#8C3B2E]" role="alert">Its leads could not be read. {form.leadsNote}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <label className="flex items-center gap-1.5 text-[12px] font-medium text-charcoal/65">For
            <select className="rounded-md border border-cardline bg-white px-2 py-2 text-[13px] text-charcoal outline-none focus:border-sage" value={form.purpose} disabled={busy} onChange={(e) => onPurpose(form, e.target.value)} aria-label={`What ${form.name} is for`}>
              {PURPOSES.map((key) => <option key={key} value={key}>{purposeLabel(key)}</option>)}
            </select>
          </label>
          <Button size="sm" variant="outline" onClick={() => onView(form)}>View leads</Button>
          <CardMenu label={`More for ${form.name}`} disabled={busy} items={[
            { label: 'Sync leads', icon: <RefreshCw size={14} />, onClick: () => onSync(form) },
            paused ? { label: 'Resume leads', icon: <Play size={14} />, onClick: () => onLeads(form, true) } : { label: 'Pause leads', icon: <Pause size={14} />, onClick: () => onLeads(form, false) },
            { label: 'Remove', icon: <Trash2 size={14} />, danger: true, onClick: () => onRemove(form) },
          ]} />
        </div>
      </div>
    </li>
  );
}

// A lead form of a Page that is not in the CRM yet.
export function OtherForm({ form, onAdd, disabled }) {
  return (
    <li className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:px-5">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-charcoal"><span className="break-words">{form.name || form.id}</span><FormStatusPill status={form.status} /></p>
        <p className="mt-0.5 break-words text-[12.5px] text-charcoal/55">{[form.pageName, `${plural(form.leads, 'lead')} at Meta so far`, form.createdAt && `made ${dateOnly(form.createdAt)}`].filter(Boolean).join(' · ')}</p>
      </div>
      <Button size="sm" variant="outline" disabled={disabled} onClick={() => onAdd(form.id)}><Plus size={13} />Add</Button>
    </li>
  );
}

// "Sync leads": which form, from which day to which day.
export function SyncDialog({ forms, preset, onClose, onStarted }) {
  const usable = forms.filter((form) => form.leadsOn);
  const [formId, setFormId] = useState(preset && usable.some((form) => form.id === preset) ? preset : 'all');
  const [from, setFrom] = useState(''); // nothing is chosen for the person: the days are theirs to pick
  const [to, setTo] = useState(istDay());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const today = istDay();
  const start = async () => {
    setBusy(true); setError('');
    try {
      const { data: body } = await api.post('/integrations/meta/forms/sync', { ids: formId === 'all' ? usable.map((form) => form.id) : [formId], from, to });
      onStarted(body);
    } catch (err) { setError(errorOf(err, 'The sync could not be started. Try again.')); setBusy(false); }
  };
  return (
    <Modal open onClose={() => !busy && onClose()} title="Sync leads" className="max-w-lg">
      <div className="space-y-4">
        <p className="text-sm text-charcoal/65">Older leads come only when you ask for them here: choose the form and the days. A lead that is already in the CRM is not added twice. Meta keeps a lead for 90 days.</p>
        {usable.length === 0 ? <p className="rounded-lg border border-dashed border-cardline bg-white px-4 py-5 text-sm text-charcoal/65">No form can be synced: add a lead form first, or resume the leads of a paused one.</p> : (
          <>
            <label className="block text-sm font-semibold text-charcoal">Lead form
              <select className={`${inputClass} mt-1.5 font-normal`} value={formId} onChange={(e) => setFormId(e.target.value)}>
                <option value="all">All forms ({usable.length})</option>
                {usable.map((form) => <option key={form.id} value={form.id}>{form.name}</option>)}
              </select>
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-semibold text-charcoal">From<input type="date" className={`${inputClass} mt-1.5 font-normal`} value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} /></label>
              <label className="block text-sm font-semibold text-charcoal">To<input type="date" className={`${inputClass} mt-1.5 font-normal`} value={to} min={from || undefined} max={today} onChange={(e) => setTo(e.target.value)} /></label>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[['Today', 0], ['Last 7 days', 7], ['Last 30 days', 30], ['Last 90 days', 90]].map(([label, back]) => (
                <button key={label} type="button" onClick={() => { setFrom(istDay(back)); setTo(today); }} className="rounded-full border border-cardline bg-white px-3 py-1.5 text-[12.5px] font-semibold text-charcoal/75 hover:bg-offwhite-200">{label}</button>
              ))}
            </div>
          </>
        )}
        {error && <p className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]" role="alert">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-cardline pt-4">
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={start} disabled={busy || usable.length === 0 || !from} title={!from ? 'Choose the From day first' : undefined}><RefreshCw size={15} />{busy ? 'Starting...' : 'Sync leads'}</Button>
        </div>
      </div>
    </Modal>
  );
}

// Where a lead came from: its ad and campaign, or that it came without an ad.
const cameFrom = (lead) => (lead.adName || lead.adId ? lead.adName || lead.adId : lead.organic ? 'Not from an ad' : '-');

export function LeadAnswers({ lead }) {
  return (
    <div className="space-y-4 text-sm">
      <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-1.5">
        <dt className="text-charcoal/55">Came on</dt><dd className="text-charcoal">{dateTime(lead.at) || '-'}{lead.platform ? ` · ${platformLabel(lead.platform)}` : ''}</dd>
        <dt className="text-charcoal/55">Form</dt><dd className="break-words text-charcoal">{lead.formName || lead.formId || '-'}{lead.formRemoved ? ' (removed from the CRM)' : ''}</dd>
        <dt className="text-charcoal/55">Page</dt><dd className="break-words text-charcoal">{lead.pageName || '-'}</dd>
        <dt className="text-charcoal/55">Ad</dt><dd className="break-words text-charcoal">{cameFrom(lead)}</dd>
        <dt className="text-charcoal/55">Ad set</dt><dd className="break-words text-charcoal">{lead.adSetName || '-'}</dd>
        <dt className="text-charcoal/55">Campaign</dt><dd className="break-words text-charcoal">{lead.campaignName || '-'}</dd>
        <dt className="text-charcoal/55">For</dt><dd><PurposePill purpose={lead.purpose} /></dd>
      </dl>
      <div className="border-t border-cardline pt-3">
        <p className="mb-2 font-semibold text-charcoal">Answers in the form</p>
        {lead.fields.length === 0 ? <p className="text-charcoal/60">No answers came with this lead.</p> : (
          <dl className="space-y-2">
            {lead.fields.map((field) => (
              <div key={field.name}>
                <dt className="text-[12px] text-charcoal/55">{field.name.replace(/_/g, ' ')}</dt>
                <dd className="break-words text-charcoal">{field.values.join(', ') || '-'}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </div>
  );
}

// The bar over the leads table while leads are ticked: how many, "select all that match", and Delete.
export function LeadPickBar({ picked, onPage, total, allMatching, onAllMatching, onClear, onDelete, disabled }) {
  const n = allMatching ? total : picked;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-[#D8E3DC] bg-[#EFF4F0] px-3.5 py-2.5 text-sm text-charcoal">
      <strong>{allMatching ? `All ${plural(total, 'lead')} that match are selected` : `${plural(n, 'lead')} selected`}</strong>
      {!allMatching && picked === onPage && total > onPage && <button type="button" onClick={onAllMatching} className="font-semibold text-teal-800 hover:underline">Select all {number(total)} leads that match</button>}
      <span className="ml-auto flex items-center gap-2">
        <button type="button" onClick={onClear} className="text-[12.5px] font-medium text-charcoal/60 hover:underline">Clear</button>
        <Button size="sm" variant="danger" disabled={disabled} onClick={onDelete}><Trash2 size={13} />Delete</Button>
      </span>
    </div>
  );
}

function LeadsTab({ reloadKey, initialForm, onChanged }) {
  const [filters, setFilters] = useState({ purpose: '', form: initialForm || '', q: '', from: '', to: '', page: 1 });
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const [typed, setTyped] = useState('');
  const [picked, setPicked] = useState(new Set()); // ids of the ticked leads on this page
  const [allMatching, setAllMatching] = useState(false); // every lead that matches the filters, on all pages
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [deleteError, setDeleteError] = useState('');
  useEffect(() => { const timer = setTimeout(() => setFilters((f) => (f.q === typed.trim() ? f : { ...f, q: typed.trim(), page: 1 })), 400); return () => clearTimeout(timer); }, [typed]);
  useEffect(() => {
    let live = true;
    api.get('/integrations/meta/leads', { params: filters, skipCache: true })
      .then(({ data: body }) => { if (live) { setData(body); setError(''); } })
      .catch((err) => { if (live) setError(errorOf(err, 'The leads could not be loaded. Try again.')); });
    return () => { live = false; };
  }, [filters, reloadKey]);
  // Another page or other filters: what was ticked is let go.
  useEffect(() => { setPicked(new Set()); setAllMatching(false); }, [filters]);
  const set = (patch) => setFilters((f) => ({ ...f, ...patch, page: 1 }));
  const filtered = Boolean(filters.purpose || filters.form || filters.q || filters.from || filters.to);
  const rows = data?.leads || [];
  const onPage = rows.filter((lead) => picked.has(lead.id)).length;
  const pageTicked = rows.length > 0 && onPage === rows.length;
  const tick = (id) => { setAllMatching(false); setPicked((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; }); };
  const tickPage = () => { setAllMatching(false); setPicked(pageTicked ? new Set() : new Set(rows.map((lead) => lead.id))); };
  const toDelete = allMatching ? data?.total || 0 : onPage;
  const remove = async () => {
    setBusy(true); setDeleteError('');
    try {
      const { purpose, form, q, from, to } = filters;
      const { data: body } = await api.post('/integrations/meta/leads/delete', allMatching ? { all: true, purpose, form, q, from, to } : { ids: rows.filter((lead) => picked.has(lead.id)).map((lead) => lead.id) });
      setNotice(`${plural(body.deleted, 'lead')} deleted from the CRM.`);
      setConfirming(false); setPicked(new Set()); setAllMatching(false);
      setFilters((f) => ({ ...f, page: 1 })); // a new filters object: the list is read again
      if (onChanged) onChanged();
    } catch (err) { setDeleteError(errorOf(err, 'The leads could not be deleted. Try again.')); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <label className="relative block"><Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-charcoal/40" aria-hidden="true" />
          <input className={`${inputClass} pl-8`} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Name, phone or city" aria-label="Search leads" />
        </label>
        <select className={inputClass} value={filters.form} onChange={(e) => set({ form: e.target.value })} aria-label="Lead form">
          <option value="">Every form</option>
          {(data?.forms || []).map((form) => <option key={form.id} value={form.id}>{form.name}{form.removed ? ' (removed)' : ''}</option>)}
        </select>
        <select className={inputClass} value={filters.purpose} onChange={(e) => set({ purpose: e.target.value })} aria-label="What the lead is for">
          <option value="">Sales, Hiring and Other</option>
          {PURPOSES.map((key) => <option key={key} value={key}>{purposeLabel(key)}</option>)}
        </select>
        <label className="flex items-center gap-2 text-[12px] text-charcoal/60">From<input type="date" className={inputClass} value={filters.from} max={filters.to || undefined} onChange={(e) => set({ from: e.target.value })} /></label>
        <label className="flex items-center gap-2 text-[12px] text-charcoal/60">To<input type="date" className={inputClass} value={filters.to} min={filters.from || undefined} onChange={(e) => set({ to: e.target.value })} /></label>
      </div>
      {error && <p className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]" role="alert">{error}</p>}
      {!data && !error && <p className="text-sm text-charcoal/60">Loading...</p>}
      {data && data.total === 0 && <p className="rounded-xl border border-dashed border-cardline bg-white px-4 py-8 text-center text-sm text-charcoal/60">{filtered ? 'No lead matches these filters.' : 'No lead has come yet. Leads show here as the added forms bring them.'}</p>}
      {notice && <p className="rounded-lg bg-sage/10 px-3.5 py-3 text-sm text-charcoal" role="status">{notice}</p>}
      {data && data.total > 0 && (
        <>
          {(onPage > 0 || allMatching) && <LeadPickBar picked={onPage} onPage={rows.length} total={data.total} allMatching={allMatching} onAllMatching={() => setAllMatching(true)} onClear={() => { setPicked(new Set()); setAllMatching(false); }} onDelete={() => { setDeleteError(''); setNotice(''); setConfirming(true); }} disabled={busy} />}
          <div className="overflow-x-auto rounded-xl border border-cardline bg-white">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="border-b border-cardline bg-offwhite-200/60 text-[11.5px] uppercase tracking-wide text-charcoal/55">
                <tr><th className="w-10 px-3 py-2.5"><input type="checkbox" className="h-4 w-4 accent-[#5F7466]" checked={pageTicked} onChange={tickPage} aria-label="Select all leads on this page" /></th><th className="px-3 py-2.5 font-semibold">Came on</th><th className="px-3 py-2.5 font-semibold">Name</th><th className="px-3 py-2.5 font-semibold">Phone</th><th className="px-3 py-2.5 font-semibold">City</th><th className="px-3 py-2.5 font-semibold">Form</th><th className="px-3 py-2.5 font-semibold">Ad it came from</th><th className="px-3 py-2.5 font-semibold">For</th></tr>
              </thead>
              <tbody className="divide-y divide-cardline">
                {data.leads.map((lead) => (
                  <tr key={lead.id} className="cursor-pointer hover:bg-offwhite-200/50" onClick={() => setOpen(lead)}>
                    <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}><input type="checkbox" className="h-4 w-4 accent-[#5F7466]" checked={allMatching || picked.has(lead.id)} onChange={() => tick(lead.id)} aria-label={`Select the lead ${lead.name || lead.phone || lead.id}`} /></td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-charcoal/75">{dateTime(lead.at) || '-'}</td>
                    <td className="px-3 py-2.5 font-medium text-charcoal"><button type="button" className="text-left hover:underline" onClick={(e) => { e.stopPropagation(); setOpen(lead); }}>{lead.name || '-'}</button></td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-charcoal/80">{lead.phone || '-'}</td>
                    <td className="px-3 py-2.5 text-charcoal/80">{lead.city || '-'}</td>
                    <td className="px-3 py-2.5 text-charcoal/80">{lead.formName || '-'}</td>
                    <td className="px-3 py-2.5 text-charcoal/80"><span className="block break-words">{cameFrom(lead)}</span><span className="block break-words text-[12px] text-charcoal/50">{lead.campaignName}</span></td>
                    <td className="px-3 py-2.5"><PurposePill purpose={lead.purpose} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-charcoal/65">
            <span>{plural(data.total, 'lead')}{data.pages > 1 ? ` · page ${data.page} of ${data.pages}` : ''}</span>
            {data.pages > 1 && <span className="flex gap-2">
              <Button size="sm" variant="outline" disabled={data.page <= 1} onClick={() => setFilters((f) => ({ ...f, page: data.page - 1 }))}>Previous</Button>
              <Button size="sm" variant="outline" disabled={data.page >= data.pages} onClick={() => setFilters((f) => ({ ...f, page: data.page + 1 }))}>Next</Button>
            </span>}
          </div>
        </>
      )}
      <Modal open={Boolean(open)} onClose={() => setOpen(null)} title={open?.name || 'Lead'} className="max-w-lg">
        {open && <LeadAnswers lead={open} />}
      </Modal>
      <Modal open={confirming} onClose={() => !busy && setConfirming(false)} title={toDelete === 1 ? 'Delete this lead' : 'Delete these leads'}>
        <div className="space-y-5">
          <p className="text-sm text-charcoal">Delete <strong>{plural(toDelete, 'lead')}</strong> from the CRM? {toDelete === 1 ? 'It is' : 'They are'} removed for good here, and nothing changes at Meta. New leads keep coming as before. While Meta still has {toDelete === 1 ? 'it' : 'them'} (90 days), "Sync leads" for those days brings {toDelete === 1 ? 'it' : 'them'} back.</p>
          {deleteError && <p className="text-sm text-[#8C3B2E]" role="alert">{deleteError}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirming(false)} disabled={busy}>Back</Button>
            <Button variant="danger" onClick={remove} disabled={busy || toDelete === 0}><Trash2 size={15} />{busy ? 'Deleting...' : `Delete ${plural(toDelete, 'lead')}`}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default function MetaForms() {
  const [data, setData] = useState(null); // { forms, counts, connected, sync }
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('forms');
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(null); // { preset: [form ids] } while the "Add lead forms" dialog is open
  const [catalog, setCatalog] = useState(null); // every form of the Pages at Meta now: { pages }
  const [catalogError, setCatalogError] = useState('');
  const [syncing, setSyncing] = useState(null); // { preset } while the "Sync leads" dialog is open
  const [removing, setRemoving] = useState(null); // the form being removed
  const [leadsKey, setLeadsKey] = useState(0);
  const [leadsView, setLeadsView] = useState({ form: '', n: 0 }); // the form the Leads tab opens on
  const wasRunning = useRef(false);
  const awaitingSync = useRef(false);

  const load = useCallback(async () => {
    try {
      const { data: body } = await api.get('/integrations/meta/forms', { skipCache: true });
      setData(body); setLoadError('');
      return body;
    } catch (err) { setLoadError(errorOf(err, 'The lead forms could not be loaded. Check the connection and try again.')); return null; }
  }, []);
  useEffect(() => { load(); }, [load]);

  // Every form of the Pages, read from Meta after the page is up (the added forms never wait for it).
  const connected = data?.connected === true;
  useEffect(() => {
    if (!connected) return undefined;
    let live = true;
    api.get('/integrations/meta/forms/catalog', { skipCache: true })
      .then(({ data: body }) => { if (live) { setCatalog(body); setCatalogError(''); } })
      .catch((err) => { if (live) setCatalogError(errorOf(err, 'The other lead forms could not be read from Meta. Try again.')); });
    return () => { live = false; };
  }, [connected]);

  // While a fetch is going, ask now and then whether it is over; then show what it brought.
  const running = Boolean(data?.sync?.running);
  useEffect(() => {
    if (!running) {
      if (wasRunning.current) {
        wasRunning.current = false;
        load().then((body) => { if (awaitingSync.current && body?.sync?.range) { awaitingSync.current = false; const text = syncResult(body.sync.range); if (body.sync.range.ok) setNotice(text); else setError(text); } });
        setLeadsKey((n) => n + 1);
      }
      return undefined;
    }
    wasRunning.current = true;
    const timer = setInterval(async () => {
      try { const { data: body } = await api.get('/integrations/meta/fetch', { skipCache: true }); setData((prev) => (prev ? { ...prev, sync: body.sync } : prev)); } catch { /* asked again at the next turn */ }
    }, 3000);
    return () => clearInterval(timer);
  }, [running, load]);

  // Live: a fetch the server made by itself brought new leads.
  useLiveEvent('integrations:changed', (info) => {
    load();
    if (info?.leads > 0) { setLeadsKey((n) => n + 1); if (info.what === 'leads') setNotice(`${plural(info.leads, 'new lead')} just came in.`); }
  });

  const call = async (request, done) => {
    setBusy(true); setError(''); setNotice('');
    try { const { data: body } = await request(); setData((prev) => ({ ...(prev || {}), ...body })); if (done) done(body); return true; }
    catch (err) { setError(errorOf(err, 'That could not be done. Try again.')); return false; }
    finally { setBusy(false); }
  };
  const setPurpose = (form, purpose) => call(() => api.patch('/integrations/meta/forms', { ids: [form.id], purpose }), () => setNotice(`"${form.name}" is now for ${purposeLabel(purpose)}.`));
  const setLeads = (form, leadsOn) => call(() => api.patch('/integrations/meta/forms', { ids: [form.id], leadsOn }), (body) => {
    setNotice(leadsOn ? `Leads of "${form.name}" are on again. Leads made from now come by themselves; use "Sync leads" for the days it was paused.` : `Leads of "${form.name}" are paused. No new lead of this form comes into the CRM.`);
    if (leadsOn) setData((prev) => ({ ...prev, ...body, sync: { ...body.sync, running: body.sync?.running || 'leads' } }));
  });
  const remove = () => call(() => api.post('/integrations/meta/forms/remove', { ids: [removing.id] }), () => { setNotice(`"${removing.name}" removed. The leads already in the CRM are kept.`); setRemoving(null); });
  const fetchNow = async () => {
    setError(''); setNotice('');
    try { const { data: body } = await api.post('/integrations/meta/fetch'); setData((prev) => ({ ...prev, sync: body.sync })); }
    catch (err) { setError(errorOf(err, 'The fetch could not be started. Try again.')); }
  };
  const viewLeads = (form) => { setLeadsView((prev) => ({ form: form.id, n: prev.n + 1 })); setTab('leads'); };

  const forms = data?.forms || [];
  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    return term ? forms.filter((form) => [form.name, form.pageName].some((value) => String(value || '').toLowerCase().includes(term))) : forms;
  }, [forms, search]);
  const others = useMemo(() => {
    const here = new Set(forms.map((form) => form.id));
    const term = search.trim().toLowerCase();
    return (catalog?.pages || []).flatMap((page) => page.forms.filter((form) => !here.has(form.id)).map((form) => ({ ...form, pageName: page.name })))
      .filter((form) => !term || [form.name, form.pageName].some((value) => String(value || '').toLowerCase().includes(term)));
  }, [catalog, forms, search]);
  const refusedPages = (catalog?.pages || []).filter((page) => page.error);
  const openAdd = (preset = []) => { setError(''); setNotice(''); setAdding({ preset }); };
  const counts = data?.counts || {};

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-charcoal">Meta forms, ads &amp; leads</h1>
          <p className="mt-1 max-w-2xl text-sm text-charcoal/60">Every lead form, campaign and ad of your Meta account shows here. Add the lead forms whose leads you want: each lead then comes into the CRM by itself, with the ad it came from.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => { setError(''); setNotice(''); setSyncing({ preset: '' }); }} disabled={busy || running || !data || forms.length === 0}><RefreshCw size={15} />Sync leads</Button>
          <Button onClick={() => openAdd()} disabled={busy || !data || data.connected === false}><Plus size={15} />Lead form</Button>
        </div>
      </div>

      {(error || loadError) && <p className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]" role="alert">{error || loadError}</p>}
      {notice && <p className="rounded-lg bg-sage/10 px-3.5 py-3 text-sm text-charcoal" role="status">{notice}</p>}
      {data && data.connected === false && <p className="rounded-lg bg-[#D9B66F]/20 px-3.5 py-3 text-sm text-charcoal" role="status">Meta is not connected, so no lead is fetched. <Link to="/admin/super/integrations" className="font-semibold text-teal-800 hover:underline">Connect it on the Integrations page.</Link></p>}
      {data && data.connected !== false && forms.length > 0 && <FetchLine sync={data.sync} onFetch={fetchNow} disabled={busy} />}
      {data && forms.length === 0 && data.sync?.running && <p className="text-sm text-charcoal/70" role="status">Fetching from Meta now...</p>}
      {!data && !loadError && <p className="rounded-xl border border-cardline bg-white px-4 py-6 text-sm text-charcoal/60">Loading...</p>}

      {data && (
        <>
          <div className="flex gap-1 border-b border-cardline" role="tablist">
            {[['forms', `Lead forms (${number(counts.all)})`], ['campaigns', 'Campaigns & ads'], ['leads', `Leads (${number(counts.leads)})`]].map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => { if (key === 'leads' && tab !== 'leads') setLeadsView((prev) => ({ form: '', n: prev.n + 1 })); setTab(key); }} className={`-mb-px border-b-2 px-3.5 py-2.5 text-sm font-semibold ${tab === key ? 'border-teal-700 text-charcoal' : 'border-transparent text-charcoal/55 hover:text-charcoal'}`}>{label}</button>
            ))}
          </div>

          {tab === 'forms' && (
            <div className="space-y-6">
              <label className="relative block"><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-charcoal/40" aria-hidden="true" />
                <input className={`${inputClass} py-2.5 pl-9`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by Page or form name" aria-label="Search lead forms" />
              </label>

              <section className="space-y-3" aria-label="Forms in the CRM">
                <h2 className="text-sm font-semibold text-charcoal">In the CRM <span className="font-normal text-charcoal/55">· {plural(shown.length, 'form')}</span></h2>
                {forms.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-cardline bg-white px-4 py-8 text-center">
                    <p className="font-semibold text-charcoal">No lead form is added yet</p>
                    <p className="mx-auto mt-1 max-w-md text-sm text-charcoal/60">Click "Add" on a form below and say what it is for. Its leads then come into the CRM by themselves.</p>
                  </div>
                ) : shown.length === 0
                  ? <p className="rounded-xl border border-dashed border-cardline bg-white px-4 py-6 text-center text-sm text-charcoal/60">No added form matches.</p>
                  : <ul className="space-y-3">{shown.map((form) => <FormCard key={form.id} form={form} busy={busy} onView={viewLeads} onPurpose={setPurpose} onLeads={setLeads} onSync={(row) => { setError(''); setNotice(''); setSyncing({ preset: row.id }); }} onRemove={setRemoving} />)}</ul>}
              </section>

              {data.connected !== false && (
                <section className="space-y-3" aria-label="Forms not added yet">
                  <h2 className="text-sm font-semibold text-charcoal">Not added yet{catalog ? <span className="font-normal text-charcoal/55"> · {plural(others.length, 'form')}</span> : ''}</h2>
                  {catalogError && <p className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]" role="alert">{catalogError}</p>}
                  {!catalog && !catalogError && <p className="rounded-xl border border-cardline bg-white px-4 py-5 text-sm text-charcoal/60">Reading the lead forms of your Pages from Meta...</p>}
                  {refusedPages.map((page) => <p key={page.id} className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]" role="alert">The lead forms of "{page.name || page.id}" could not be read. {page.error}</p>)}
                  {catalog && catalog.pages.length === 0 && <p className="rounded-xl border border-dashed border-cardline bg-white px-4 py-5 text-sm text-charcoal/65">No Facebook Page is ticked on the Integrations page.</p>}
                  {catalog && catalog.pages.length > 0 && others.length === 0 && refusedPages.length < catalog.pages.length && <p className="rounded-xl border border-dashed border-cardline bg-white px-4 py-5 text-sm text-charcoal/60">{search.trim() ? 'No other form matches.' : 'Every lead form of your Pages is already in the CRM.'}</p>}
                  {others.length > 0 && <ul className="divide-y divide-cardline overflow-hidden rounded-xl border border-cardline bg-white">{others.map((form) => <OtherForm key={form.id} form={form} disabled={busy} onAdd={(id) => openAdd([id])} />)}</ul>}
                </section>
              )}
            </div>
          )}

          {tab === 'campaigns' && (data.connected === false
            ? <p className="rounded-xl border border-dashed border-cardline bg-white px-4 py-8 text-center text-sm text-charcoal/60">Connect Meta to see the campaigns and ads.</p>
            : <MetaCampaigns onAddForm={(id) => openAdd([id])} />)}

          {tab === 'leads' && <LeadsTab key={leadsView.n} reloadKey={leadsKey} initialForm={leadsView.form} onChanged={load} />}
        </>
      )}

      {adding && <AddMetaForms preset={adding.preset} onClose={() => setAdding(null)} onAdded={(body) => {
        const { result } = body;
        setData((prev) => ({ ...(prev || {}), ...body, sync: { ...body.sync, running: body.sync?.running || (result.new > 0 ? 'forms' : '') } }));
        setNotice([result.new > 0 ? `${plural(result.new, 'form')} added. ${result.new === 1 ? 'Its' : 'Their'} new leads come by themselves from now on. For older leads use "Sync leads".` : '', result.kept > 0 ? `${plural(result.kept, 'form')} ${result.kept === 1 ? 'was' : 'were'} already added (what ${result.kept === 1 ? 'it is' : 'they are'} for was updated).` : '', ...result.skipped].filter(Boolean).join(' '));
        setAdding(null); setTab('forms');
      }} />}

      {syncing && <SyncDialog forms={forms} preset={syncing.preset} onClose={() => setSyncing(null)} onStarted={(body) => {
        awaitingSync.current = true;
        setData((prev) => ({ ...(prev || {}), ...body, sync: { ...body.sync, running: body.sync?.running || 'range' } }));
        setSyncing(null);
      }} />}

      <Modal open={Boolean(removing)} onClose={() => !busy && setRemoving(null)} title="Remove this lead form">
        {removing && (
          <div className="space-y-5">
            <p className="text-sm text-charcoal">Remove <strong>"{removing.name}"</strong> from the CRM? It leaves this list and no new lead of it comes into the CRM. The {plural(removing.leads, 'lead')} already here {removing.leads === 1 ? 'is' : 'are'} kept, and nothing changes at Meta. You can add it again later.</p>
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
