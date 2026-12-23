import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import api from '../api/axios.js';
import Button from '../components/ui/Button.jsx';
import Modal from '../components/ui/Modal.jsx';
import { FormStatusPill, PURPOSES, dateOnly, inputClass, plural, purposeLabel } from './metaParts.jsx';

// The dialog where lead forms are chosen. It shows the lead forms of the Pages as they are at Meta right now (read
// live, not saved). Tick the forms, say what they are for, and add: from then on their new leads come into the CRM
// by themselves. Leads made before are never brought automatically: they come only with "Sync leads".
const matches = (term, ...values) => !term || values.some((value) => String(value || '').toLowerCase().includes(term));

export function CatalogForm({ form, picked, onPick }) {
  return (
    <li>
      <label className={`flex items-start gap-3 px-3.5 py-3 ${form.added ? '' : 'cursor-pointer hover:bg-offwhite-200/40'}`}>
        <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-[#5F7466]" checked={form.added || picked} disabled={form.added} onChange={() => onPick(form.id)} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-charcoal"><span className="break-words">{form.name || form.id}</span><FormStatusPill status={form.status} />{form.added && <span className="text-[12px] font-normal text-charcoal/55">Already added · {purposeLabel(form.purpose)}</span>}</span>
          <span className="block text-[12.5px] text-charcoal/55">{[`${plural(form.leads, 'lead')} at Meta so far`, form.createdAt && `made ${dateOnly(form.createdAt)}`].filter(Boolean).join(' · ')}</span>
        </span>
      </label>
    </li>
  );
}

export default function AddMetaForms({ preset = [], onClose, onAdded }) {
  const [data, setData] = useState(null); // { pages: [{ id, name, error, forms }] }
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState(() => new Set(preset)); // the forms ticked when the dialog opens
  const [purpose, setPurpose] = useState('');

  const load = useCallback(async (fresh = false) => {
    setLoading(true); setError('');
    try {
      const { data: body } = await api.get('/integrations/meta/forms/catalog', { params: fresh ? { fresh: 1 } : {}, skipCache: true });
      setData(body);
    } catch (err) { setError(err.response?.data?.message || 'The lead forms could not be read from Meta. Try again.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const term = search.trim().toLowerCase();
  const pages = useMemo(() => (data?.pages || []).map((page) => ({ ...page, shown: page.forms.filter((form) => matches(term, form.name, page.name)) })), [data, term]);
  const total = (data?.pages || []).reduce((sum, page) => sum + page.forms.length, 0);
  const toggle = (id) => setPicked((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  const add = async () => {
    setBusy(true); setError('');
    try {
      const { data: body } = await api.post('/integrations/meta/forms/add', { forms: [...picked], purpose });
      onAdded(body);
    } catch (err) { setError(err.response?.data?.message || 'The lead forms could not be added. Try again.'); setBusy(false); }
  };

  return (
    <Modal open onClose={() => !busy && onClose()} title="Add lead forms" className="max-w-2xl">
      <div className="space-y-4">
        <p className="text-sm text-charcoal/65">These are the lead forms of your Facebook Pages right now. Tick the forms whose leads you want in the CRM.</p>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <label className="relative block flex-1"><Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-charcoal/40" aria-hidden="true" />
            <input className={`${inputClass} pl-8`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by Page or form name" aria-label="Search lead forms" />
          </label>
          <Button size="sm" variant="outline" disabled={loading || busy} onClick={() => load(true)}><RefreshCw size={13} />{loading ? 'Reading...' : 'Read again'}</Button>
        </div>

        {error && <p className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]" role="alert">{error}</p>}
        {loading && !data && <p className="rounded-lg border border-cardline bg-white px-4 py-8 text-center text-sm text-charcoal/60">Reading the lead forms from Meta...</p>}
        {data && data.pages.length === 0 && <p className="rounded-lg border border-dashed border-cardline bg-white px-4 py-6 text-sm text-charcoal/65">No Facebook Page is ticked. Go back to Integrations and tick the Pages the CRM may read.</p>}
        {data && data.pages.length > 0 && (
          <div className="max-h-[44vh] space-y-3 overflow-y-auto pr-0.5">
            {pages.map((page) => (
              <section key={page.id} className="overflow-hidden rounded-lg border border-cardline bg-white">
                <header className="border-b border-cardline bg-offwhite-200/50 px-3.5 py-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-charcoal/50">Facebook Page</p>
                  <p className="break-words text-sm font-semibold text-charcoal">{page.name || page.id} <span className="font-normal text-charcoal/50">· {plural(page.forms.length, 'form')}</span></p>
                </header>
                {page.error && <p className="px-3.5 py-3 text-sm text-[#8C3B2E]" role="alert">The lead forms of this Page could not be read. {page.error}</p>}
                {!page.error && page.forms.length === 0 && <p className="px-3.5 py-3 text-sm text-charcoal/60">This Page has no lead form yet. A lead form is made in Meta Ads Manager when an ad with an Instant Form is set up.</p>}
                {!page.error && page.forms.length > 0 && page.shown.length === 0 && <p className="px-3.5 py-3 text-sm text-charcoal/60">No form of this Page matches.</p>}
                {page.shown.length > 0 && <ul className="divide-y divide-cardline">{page.shown.map((form) => <CatalogForm key={form.id} form={form} picked={picked.has(form.id)} onPick={toggle} />)}</ul>}
                {page.cut && <p className="border-t border-cardline px-3.5 py-2 text-[12.5px] text-charcoal/60">This Page has more forms than are shown here.</p>}
              </section>
            ))}
          </div>
        )}

        <div className="grid gap-4 border-t border-cardline pt-4 sm:grid-cols-2">
          <fieldset>
            <legend className="mb-1.5 text-sm font-semibold text-charcoal">These forms are for</legend>
            <div className="flex flex-wrap gap-1.5">
              {PURPOSES.map((key) => (
                <button key={key} type="button" aria-pressed={purpose === key} onClick={() => setPurpose(key)} className={`rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${purpose === key ? 'bg-teal-700 text-white' : 'border border-cardline bg-white text-charcoal/75 hover:bg-offwhite-200'}`}>{purposeLabel(key)}</button>
              ))}
            </div>
            <p className="mt-1.5 text-[12px] text-charcoal/55">Leads of sales forms go to Sales, of hiring forms to HR. You can change this later.</p>
          </fieldset>
          <div>
            <p className="mb-1.5 text-sm font-semibold text-charcoal">Which leads come</p>
            <p className="text-sm text-charcoal/70">New leads, from the moment you add the form, come by themselves.</p>
            <p className="mt-1 text-[12px] text-charcoal/55">Older leads are not brought automatically. Use "Sync leads" and choose the days when you want them.</p>
          </div>
        </div>

        <div className="flex flex-col gap-2 border-t border-cardline pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-charcoal/65">{total === 0 && data ? '' : picked.size === 0 ? 'Tick the forms to add.' : !purpose ? `${plural(picked.size, 'form')} ticked. Now say what ${picked.size === 1 ? 'it is' : 'they are'} for.` : `${plural(picked.size, 'form')} for ${purposeLabel(purpose)}.`}</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button onClick={add} disabled={busy || picked.size === 0 || !purpose}>{busy ? 'Adding...' : 'Add to the CRM'}</Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
