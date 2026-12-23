import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, ExternalLink, ImageOff, RefreshCw, Search } from 'lucide-react';
import api from '../api/axios.js';
import Button from '../components/ui/Button.jsx';
import { dateTime, inputClass, plural } from './metaParts.jsx';

// Super Admin > Integrations > Meta > Campaigns & ads. Every campaign of the ad account as it is at Meta right now.
// Only to look at: nothing here is saved. The list never waits for the whole account: the first campaigns show at
// once and the rest come a page at a time; the ads of a campaign are read when it is opened. Each ad says how it
// brings people in and, when it opens a lead form, whether that form's leads come into the CRM.
const matches = (term, ...values) => !term || values.some((value) => String(value || '').toLowerCase().includes(term));
const errorOf = (err, fallback) => err.response?.data?.message || fallback;
const AUTO_READ = 500; // campaigns read by themselves; more come with "Show more campaigns"

// Meta's status of an ad or campaign, in plain words.
const STATUS = {
  ACTIVE: ['Running', 'bg-teal-700/10 text-teal-800'],
  PAUSED: ['Paused', 'bg-charcoal/10 text-charcoal/70'],
  CAMPAIGN_PAUSED: ['Campaign paused', 'bg-charcoal/10 text-charcoal/70'],
  ADSET_PAUSED: ['Ad set paused', 'bg-charcoal/10 text-charcoal/70'],
  IN_PROCESS: ['Being set up', 'bg-[#D9B66F]/30 text-charcoal'],
  PENDING_REVIEW: ['In review', 'bg-[#D9B66F]/30 text-charcoal'],
  WITH_ISSUES: ['Has issues', 'bg-[#8C3B2E]/10 text-[#8C3B2E]'],
  DISAPPROVED: ['Not approved', 'bg-[#8C3B2E]/10 text-[#8C3B2E]'],
  PENDING_BILLING_INFO: ['Payment details needed', 'bg-[#8C3B2E]/10 text-[#8C3B2E]'],
  ARCHIVED: ['Archived', 'bg-charcoal/10 text-charcoal/60'],
};
const words = (value) => String(value || '').toLowerCase().replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
export const statusLabel = (status) => STATUS[status]?.[0] || words(status);
export function StatusPill({ status }) {
  if (!status) return null;
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS[status]?.[1] || 'bg-charcoal/10 text-charcoal/70'}`}>{statusLabel(status)}</span>;
}
// "OUTCOME_LEADS" -> "Leads"
export const objectiveLabel = (objective) => words(String(objective || '').replace(/^OUTCOME_/, ''));

// How an ad brings people in, in words.
const KIND = {
  whatsapp: 'Opens WhatsApp. These leads will come with the WhatsApp connection.',
  call: 'Has a call button. Meta gives no lead for a call.',
  message: 'Opens a chat (Messenger or Instagram).',
  website: 'Opens a website. Its leads are filled on the website, not at Meta.',
};

// The ad's picture. Meta's picture links stop working after a while, so a broken one shows a plain box.
function Thumb({ src }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-cardline bg-offwhite-200 text-charcoal/30" aria-hidden="true"><ImageOff size={16} /></span>;
  return <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="h-11 w-11 shrink-0 rounded-md border border-cardline object-cover" />;
}

export function AdLine({ ad, account, onAddForm }) {
  return (
    <li className="flex items-start gap-3 py-3 pl-10 pr-3.5">
      <Thumb src={ad.thumbnailUrl} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-charcoal">
          <span className="break-words">{ad.name || ad.id}</span><StatusPill status={ad.status} />
          <a href={`https://adsmanager.facebook.com/adsmanager/manage/ads?act=${encodeURIComponent(String(ad.accountId || account).replace(/^act_/, ''))}&selected_ad_ids=${encodeURIComponent(ad.id)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12px] font-medium text-teal-800 hover:underline"><ExternalLink size={12} />Open in Ads Manager</a>
        </p>
        {ad.adSetName && <p className="mt-0.5 break-words text-[12.5px] text-charcoal/55">Ad set: {ad.adSetName}</p>}
        {ad.kind === 'form' ? (
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-charcoal/70">
            <span className="break-words">Lead form: <strong className="font-semibold text-charcoal">{ad.formName || 'a Meta form'}</strong></span>
            {ad.formAdded
              ? <span className="rounded-full bg-teal-700/10 px-2 py-0.5 text-[11px] font-semibold text-teal-800">Leads come into the CRM</span>
              : <><span className="rounded-full bg-[#D9B66F]/30 px-2 py-0.5 text-[11px] font-semibold text-charcoal">Form not added yet</span><button type="button" onClick={() => onAddForm(ad.formId)} className="font-semibold text-teal-800 hover:underline">Add this form</button></>}
            {ad.leads > 0 && <span>· {plural(ad.leads, 'lead')} in the CRM from this ad</span>}
          </p>
        ) : <p className="mt-0.5 text-[12.5px] text-charcoal/55">{KIND[ad.kind] || 'No lead form on this ad.'}</p>}
      </div>
    </li>
  );
}

// One campaign: its line, and (when open) its ads. `inside` = { loading } | { error } | { ads, cut } | undefined.
export function CampaignRow({ campaign, isOpen, inside, account, onToggle, onRetry, onAddForm }) {
  const running = (inside?.ads || []).filter((ad) => ad.status === 'ACTIVE').length;
  const line = [campaign.objective && `Goal: ${objectiveLabel(campaign.objective)}`, inside?.ads && plural(inside.ads.length, 'ad'), running > 0 && `${running} running`, campaign.leads > 0 && `${plural(campaign.leads, 'lead')} in the CRM`].filter(Boolean).join(' · ');
  return (
    <li className="overflow-hidden rounded-xl border border-cardline bg-white">
      <button type="button" onClick={() => onToggle(campaign.id)} aria-expanded={isOpen} className="flex w-full items-start gap-2.5 px-3.5 py-3 text-left hover:bg-offwhite-200/40">
        {isOpen ? <ChevronDown size={16} className="mt-0.5 shrink-0 text-charcoal/50" /> : <ChevronRight size={16} className="mt-0.5 shrink-0 text-charcoal/50" />}
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-charcoal"><span className="break-words">{campaign.name || campaign.id}</span><StatusPill status={campaign.status} /></span>
          <span className="mt-0.5 block text-[12.5px] text-charcoal/55">{line || 'Open to see its ads'}</span>
        </span>
      </button>
      {isOpen && (
        <div className="border-t border-cardline">
          {(!inside || inside.loading) && <p className="py-3 pl-10 pr-3.5 text-[12.5px] text-charcoal/60" role="status">Reading the ads of this campaign...</p>}
          {inside?.error && <p className="py-3 pl-10 pr-3.5 text-[12.5px] text-[#8C3B2E]" role="alert">{inside.error} <button type="button" onClick={() => onRetry(campaign.id)} className="font-semibold underline">Try again</button></p>}
          {inside?.ads && inside.ads.length === 0 && <p className="py-3 pl-10 pr-3.5 text-[12.5px] text-charcoal/55">This campaign has no ad.</p>}
          {inside?.ads?.length > 0 && <ul className="divide-y divide-cardline">{inside.ads.map((ad) => <AdLine key={ad.id} ad={ad} account={account} onAddForm={onAddForm} />)}</ul>}
          {inside?.cut && <p className="border-t border-cardline py-2 pl-10 pr-3.5 text-[12.5px] text-charcoal/60">This campaign has more ads than are shown here.</p>}
        </div>
      )}
    </li>
  );
}

export default function MetaCampaigns({ onAddForm }) {
  const [accounts, setAccounts] = useState(null); // null until Meta has answered once
  const [account, setAccount] = useState('');
  const [campaigns, setCampaigns] = useState([]);
  const [next, setNext] = useState(''); // the cursor of the next page ('' = every campaign is here)
  const [readAt, setReadAt] = useState(null);
  const [loading, setLoading] = useState(true); // the first page
  const [error, setError] = useState('');
  const [moreError, setMoreError] = useState('');
  const [limit, setLimit] = useState(AUTO_READ);
  const [search, setSearch] = useState('');
  const [runningOnly, setRunningOnly] = useState(false);
  const [open, setOpen] = useState(new Set());
  const [adsBy, setAdsBy] = useState({}); // campaign id -> { loading } | { error } | { ads, cut }
  const turn = useRef(0); // answers of an older list (another account, another filter) are dropped

  const start = useCallback(async (which, running, fresh = false) => {
    turn.current += 1; const mine = turn.current;
    setLoading(true); setError(''); setMoreError(''); setCampaigns([]); setNext(''); setAdsBy({}); setOpen(new Set()); setLimit(AUTO_READ);
    try {
      const { data: body } = await api.get('/integrations/meta/campaigns', { params: { account: which, ...(running ? { running: 1 } : {}), ...(fresh ? { fresh: 1 } : {}) }, skipCache: true });
      if (mine !== turn.current) return;
      setAccounts(body.accounts); setAccount(body.account); setCampaigns(body.campaigns); setNext(body.next); setReadAt(body.readAt);
    } catch (err) { if (mine === turn.current) setError(errorOf(err, 'The campaigns could not be read from Meta. Try again.')); }
    finally { if (mine === turn.current) setLoading(false); }
  }, []);
  useEffect(() => { start('', false); }, [start]);

  // The rest of the campaigns come by themselves, a page at a time, while the first ones can already be used.
  const waiting = Boolean(next) && !loading && !error && !moreError && campaigns.length < limit;
  useEffect(() => {
    if (!waiting) return undefined;
    const mine = turn.current; let live = true;
    api.get('/integrations/meta/campaigns', { params: { account, after: next, ...(runningOnly ? { running: 1 } : {}) }, skipCache: true })
      .then(({ data: body }) => {
        if (!live || mine !== turn.current) return;
        setCampaigns((prev) => { const here = new Set(prev.map((campaign) => campaign.id)); return [...prev, ...body.campaigns.filter((campaign) => !here.has(campaign.id))]; });
        setNext(body.next);
      })
      .catch((err) => { if (live && mine === turn.current) setMoreError(errorOf(err, 'The rest of the campaigns could not be read from Meta.')); });
    return () => { live = false; };
  }, [waiting, next, account, runningOnly]);

  // The ads of a campaign are read when it is opened.
  const loadAds = async (id, fresh = false) => {
    const mine = turn.current;
    setAdsBy((prev) => ({ ...prev, [id]: { loading: true } }));
    try {
      const { data: body } = await api.get(`/integrations/meta/campaigns/${encodeURIComponent(id)}/ads`, { params: fresh ? { fresh: 1 } : {}, skipCache: true });
      if (mine === turn.current) setAdsBy((prev) => ({ ...prev, [id]: { ads: body.ads, cut: body.cut } }));
    } catch (err) { if (mine === turn.current) setAdsBy((prev) => ({ ...prev, [id]: { error: errorOf(err, 'The ads of this campaign could not be read from Meta.') } })); }
  };
  const toggle = (id) => {
    const opening = !open.has(id);
    setOpen((prev) => { const set = new Set(prev); if (set.has(id)) set.delete(id); else set.add(id); return set; });
    if (opening && !adsBy[id]) loadAds(id);
  };

  const term = search.trim().toLowerCase();
  const shown = useMemo(() => campaigns.filter((campaign) => matches(term, campaign.name) || (adsBy[campaign.id]?.ads || []).some((ad) => matches(term, ad.name, ad.adSetName, ad.formName))), [campaigns, adsBy, term]);

  return (
    <div className="space-y-4">
      <p className="text-sm text-charcoal/60">Everything in the ad account right now, only to look at. Open a campaign to see its ads. Leads come by lead form; spend and reports will come with Marketing.</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        {accounts?.length > 1 && (
          <select className={`${inputClass} sm:w-56`} value={account} disabled={loading} onChange={(e) => start(e.target.value, runningOnly)} aria-label="Ad account">
            {accounts.map((row) => <option key={row.id} value={row.id}>{row.name || row.id}</option>)}
          </select>
        )}
        <label className="relative block flex-1"><Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-charcoal/40" aria-hidden="true" />
          <input className={`${inputClass} pl-8`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by campaign name" aria-label="Search campaigns" />
        </label>
        <label className="flex shrink-0 cursor-pointer items-center gap-2 text-[12.5px] font-medium text-charcoal/75"><input type="checkbox" className="h-4 w-4 accent-[#5F7466]" checked={runningOnly} disabled={loading} onChange={(e) => { setRunningOnly(e.target.checked); start(account, e.target.checked); }} />Running campaigns only</label>
        <Button size="sm" variant="outline" disabled={loading} onClick={() => start(account, runningOnly, true)}><RefreshCw size={13} />{loading ? 'Reading...' : 'Read again'}</Button>
      </div>

      {error && <p className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]" role="alert">{error}</p>}
      {loading && <p className="rounded-xl border border-cardline bg-white px-4 py-6 text-center text-sm text-charcoal/60" role="status">Reading the first campaigns from Meta...</p>}
      {!loading && accounts && accounts.length === 0 && <p className="rounded-xl border border-dashed border-cardline bg-white px-4 py-6 text-sm text-charcoal/65">No ad account is ticked. Go back to Integrations and tick the ad accounts the CRM may read.</p>}
      {!loading && !error && accounts?.length > 0 && (
        <>
          <p className="flex flex-wrap items-center gap-x-2 text-[13px] text-charcoal/60" role="status">
            <span>{plural(campaigns.length, 'campaign')}{next ? ' so far' : ''}{readAt ? ` · read from Meta ${dateTime(readAt)}` : ''}</span>
            {waiting && <span className="inline-flex items-center gap-1.5 text-teal-800"><RefreshCw size={12} className="animate-spin" aria-hidden="true" />Reading more...</span>}
          </p>
          {shown.length === 0 && !waiting && <p className="rounded-xl border border-dashed border-cardline bg-white px-4 py-8 text-center text-sm text-charcoal/60">{campaigns.length > 0 ? 'No campaign matches.' : runningOnly ? 'No campaign is running. Untick "Running campaigns only" to see the others.' : 'This ad account has no campaign.'}</p>}
          {shown.length > 0 && <ul className="space-y-3">{shown.map((campaign) => <CampaignRow key={campaign.id} campaign={campaign} isOpen={open.has(campaign.id)} inside={adsBy[campaign.id]} account={account} onToggle={toggle} onRetry={(id) => loadAds(id, true)} onAddForm={onAddForm} />)}</ul>}
          {moreError && <p className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]" role="alert">{moreError} <button type="button" onClick={() => setMoreError('')} className="font-semibold underline">Try again</button></p>}
          {next && !moreError && campaigns.length >= limit && <div className="text-center"><Button size="sm" variant="outline" onClick={() => setLimit((value) => value + AUTO_READ)}>Show more campaigns</Button></div>}
        </>
      )}
    </div>
  );
}
