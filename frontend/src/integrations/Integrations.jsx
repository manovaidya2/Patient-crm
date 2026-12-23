import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Check, Eye, EyeOff, MessageCircle, Plug, RefreshCw, Unplug, X } from 'lucide-react';
import api from '../api/axios.js';
import Button from '../components/ui/Button.jsx';
import Modal from '../components/ui/Modal.jsx';

// Super Admin settings > Integrations: the one place where the business's outside accounts are connected (Meta now,
// WhatsApp later). Sales, HR and Marketing only read what is fetched from here.
const inputClass = 'w-full min-w-0 rounded-md border border-cardline bg-white px-3 py-2 text-sm text-charcoal outline-none focus:border-sage focus:ring-2 focus:ring-sage/15';
const dateTime = (value) => (value ? new Date(value).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const date = (value) => (value ? new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');

const STATES = {
  connected: { label: 'Connected', className: 'bg-teal-700/10 text-teal-800' },
  problem: { label: 'Needs attention', className: 'bg-[#D9B66F]/30 text-charcoal' },
  disconnected: { label: 'Disconnected', className: 'bg-charcoal/10 text-charcoal/70' },
  not_connected: { label: 'Not connected', className: 'bg-charcoal/10 text-charcoal/70' },
};

export function StatePill({ state }) {
  const item = STATES[state] || STATES.not_connected;
  return <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${item.className}`}>{item.label}</span>;
}

// "ends in ab12, does not expire" / "ends in ab12, expires on 12 Mar 2027 (in 40 days)"
export const tokenLine = (meta) => {
  const tail = meta.tokenTail ? `Ends in ${meta.tokenTail}` : 'Saved';
  if (meta.neverExpires) return `${tail} · does not expire`;
  if (!meta.expiresAt) return tail;
  const days = Number(meta.expiresInDays);
  const left = days < 0 ? 'expired' : days === 0 ? 'expires today' : `in ${days} day${days === 1 ? '' : 's'}`;
  return `${tail} · expires on ${date(meta.expiresAt)} (${left})`;
};

function TokenField({ value, onChange, autoFocus }) {
  const [show, setShow] = useState(false);
  return (
    <div className="flex gap-2">
      <input className={inputClass} type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} placeholder="Paste the access token" autoComplete="off" spellCheck={false} autoFocus={autoFocus} aria-label="Access token" />
      <button type="button" onClick={() => setShow((v) => !v)} className="shrink-0 rounded-md border border-cardline bg-white px-2.5 text-charcoal/70 hover:bg-offwhite-200" aria-label={show ? 'Hide the token' : 'Show the token'} title={show ? 'Hide' : 'Show'}>
        {show ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
    </div>
  );
}

export function TokenSteps({ guide }) {
  const permissions = guide?.permissions || [];
  return (
    <details className="rounded-lg border border-cardline bg-white px-4 py-3 text-sm text-charcoal">
      <summary className="cursor-pointer font-semibold">How to get the access token</summary>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-charcoal/80">
        <li>Open <strong>Meta Business Settings</strong> (business.facebook.com/settings) with an admin login of the business.</li>
        <li>Go to <strong>Users &gt; System users</strong> and add one. Name it "CRM" and choose the <strong>Employee</strong> role: it is enough, and Meta allows a business only one Admin system user.</li>
        <li>Use <strong>Assign assets</strong> to give it the ad accounts and the Facebook Pages the ads run on.</li>
        <li>Click <strong>Generate token</strong>, choose the business's Meta app, set the expiry to <strong>Never</strong> and tick these permissions:
          <ul className="mt-2 space-y-1">
            {permissions.map((item) => (
              <li key={item.key} className="flex flex-wrap items-baseline gap-x-2">
                <code className="rounded bg-offwhite-200 px-1.5 py-0.5 text-[12px]">{item.key}</code>
                <span className="text-[12.5px] text-charcoal/60">{item.for}</span>
              </li>
            ))}
          </ul>
        </li>
        <li>Copy the token and paste it here.</li>
      </ol>
      <p className="mt-3 text-[12.5px] text-charcoal/60">No Meta app yet? Make one at developers.facebook.com (type: Business) and add it to the business first.</p>
    </details>
  );
}

function Fact({ label, children }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-charcoal/50">{label}</p>
      <p className="mt-0.5 break-words text-sm text-charcoal">{children}</p>
    </div>
  );
}

export function CanRead({ items }) {
  return (
    <ul className="space-y-2">
      {items.map((item) => (
        <li key={item.key} className="flex items-start gap-2.5 text-sm">
          <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${item.ok ? 'bg-teal-700/10 text-teal-800' : 'bg-[#8C3B2E]/10 text-[#8C3B2E]'}`} aria-hidden="true">
            {item.ok ? <Check size={13} /> : <X size={13} />}
          </span>
          <span className="min-w-0">
            <span className="font-medium text-charcoal">{item.label}</span>
            <span className="text-charcoal/55"> · {item.ok ? 'allowed' : 'not allowed yet'}</span>
            {!item.ok && item.missing?.length > 0 && <span className="block text-[12.5px] text-charcoal/60">The token is missing: {item.missing.join(', ')}. Add {item.missing.length === 1 ? 'it' : 'them'} when you generate the token, then use "Replace token".</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

// A list of ad accounts or Pages with a tick each: ticked = the CRM reads it.
export function AssetList({ title, hint, empty, rows, picked, onToggle, disabled, line }) {
  return (
    <div>
      <p className="font-semibold text-charcoal">{title} <span className="font-normal text-charcoal/50">({rows.length})</span></p>
      <p className="mt-0.5 text-[12.5px] text-charcoal/60">{hint}</p>
      {rows.length === 0 ? <p className="mt-2 rounded-lg border border-dashed border-cardline px-3 py-3 text-sm text-charcoal/60">{empty}</p> : (
        <ul className="mt-2 divide-y divide-cardline overflow-hidden rounded-lg border border-cardline bg-white">
          {rows.map((row) => (
            <li key={row.id}>
              <label className={`flex items-start gap-3 px-3 py-2.5 ${disabled ? '' : 'cursor-pointer hover:bg-offwhite-200/60'}`}>
                <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-[#5F7466]" checked={picked.has(row.id)} disabled={disabled} onChange={() => onToggle(row.id)} />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-charcoal">
                    <span className="break-words">{row.name || row.id}</span>
                    {row.statusLabel && !row.active && <span className="rounded-full bg-[#D9B66F]/30 px-2 py-0.5 text-[11px] font-semibold text-charcoal/80">{row.statusLabel}</span>}
                    {row.missing && <span className="rounded-full bg-[#8C3B2E]/10 px-2 py-0.5 text-[11px] font-semibold text-[#8C3B2E]">No longer in the token's list</span>}
                  </span>
                  <span className="block break-words text-[12.5px] text-charcoal/55">{line(row)}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const sameSet = (a, b) => a.size === b.size && [...a].every((id) => b.has(id));
const usedIds = (rows) => new Set((rows || []).filter((row) => row.use).map((row) => row.id));

export default function Integrations() {
  const [data, setData] = useState(null); // { meta, guide }
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [token, setToken] = useState('');
  const [replacing, setReplacing] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [accounts, setAccounts] = useState(new Set());
  const [pages, setPages] = useState(new Set());

  const take = useCallback((meta) => {
    setData((prev) => ({ ...(prev || {}), meta }));
    setAccounts(usedIds(meta.adAccounts));
    setPages(usedIds(meta.pages));
  }, []);

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const { data: body } = await api.get('/integrations', { skipCache: true });
      setData({ meta: body.meta, guide: body.guide });
      setAccounts(usedIds(body.meta.adAccounts));
      setPages(usedIds(body.meta.pages));
    } catch (err) {
      setLoadError(err.response?.data?.message || 'The integrations could not be loaded. Check the connection and try again.');
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const call = async (name, request, done) => {
    setBusy(name); setError(''); setNotice('');
    try {
      const { data: body } = await request();
      take(body.meta);
      if (done) done(body);
      return true;
    } catch (err) {
      // A failed check still returns the connection as it now stands.
      if (err.response?.data?.meta) take(err.response.data.meta);
      setError(err.response?.data?.message || 'That could not be done. Try again.');
      return false;
    } finally { setBusy(''); }
  };

  const meta = data?.meta;
  const live = meta?.state === 'connected' || meta?.state === 'problem';
  const selectionChanged = useMemo(() => Boolean(meta) && (!sameSet(accounts, usedIds(meta.adAccounts)) || !sameSet(pages, usedIds(meta.pages))), [meta, accounts, pages]);
  const toggle = (set, setter) => (id) => { const next = new Set(set); if (next.has(id)) next.delete(id); else next.add(id); setter(next); };

  const connect = (event) => {
    event.preventDefault();
    call('connect', () => api.post('/integrations/meta/connect', { accessToken: token.trim() }), (body) => {
      setToken(''); setReplacing(false);
      setNotice(`Connected to Meta as ${body.meta.account?.name || 'the business'}. ${body.meta.adAccounts.length} ad account${body.meta.adAccounts.length === 1 ? '' : 's'} and ${body.meta.pages.length} Page${body.meta.pages.length === 1 ? '' : 's'} found.`);
    });
  };
  const checkNow = () => call('check', () => api.post('/integrations/meta/check'), () => setNotice('Checked just now: the connection is working.'));
  const saveSelection = () => call('assets', () => api.patch('/integrations/meta/assets', { adAccounts: [...accounts], pages: [...pages] }), () => setNotice('Selection saved.'));
  const disconnect = () => call('disconnect', () => api.post('/integrations/meta/disconnect'), () => { setDisconnecting(false); setNotice('Meta is disconnected. Everything fetched so far is kept.'); });

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-charcoal/55">Super Admin settings</p>
          <h1 className="flex items-center gap-3 font-display text-2xl font-bold text-charcoal"><Plug size={20} aria-hidden="true" />Integrations</h1>
          <p className="mt-1 max-w-2xl text-sm text-charcoal/60">Connect the business's outside accounts here, once. Sales, HR and Marketing read what is fetched from here.</p>
        </div>
        <Button variant="outline" onClick={load} disabled={Boolean(busy)}><RefreshCw size={15} />Refresh</Button>
      </div>

      {(error || loadError) && <p className="rounded-lg bg-[#8C3B2E]/8 px-3.5 py-3 text-sm text-[#8C3B2E]" role="alert">{error || loadError}</p>}
      {notice && <p className="rounded-lg bg-sage/10 px-3.5 py-3 text-sm text-charcoal" role="status">{notice}</p>}

      {!data && !loadError && <p className="rounded-xl border border-cardline bg-white px-4 py-6 text-sm text-charcoal/60">Loading...</p>}

      {meta && (
        <section className="space-y-5 rounded-xl border border-cardline bg-white px-4 py-5 sm:px-6" aria-label="Meta">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="flex flex-wrap items-center gap-2.5 font-display text-lg font-bold text-charcoal">Meta <span className="font-sans text-sm font-normal text-charcoal/55">Facebook &amp; Instagram</span><StatePill state={meta.state} /></h2>
              <p className="mt-1 max-w-2xl text-sm text-charcoal/60">Ads and the leads they bring. The CRM only reads from Meta: it never changes an ad or a budget.</p>
            </div>
            {live && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={checkNow}><RefreshCw size={13} />{busy === 'check' ? 'Checking...' : 'Check now'}</Button>
                <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => { setError(''); setNotice(''); setToken(''); setReplacing(true); }}>Replace token</Button>
                <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => { setError(''); setNotice(''); setDisconnecting(true); }}><Unplug size={13} />Disconnect</Button>
              </div>
            )}
          </div>

          {!live && (
            <form onSubmit={connect} className="space-y-4">
              {meta.state === 'disconnected' && <p className="rounded-lg bg-offwhite-200 px-3.5 py-3 text-sm text-charcoal/75">Disconnected{meta.disconnectedAt ? ` on ${dateTime(meta.disconnectedAt)}` : ''}{meta.disconnectedByName ? ` by ${meta.disconnectedByName}` : ''}. Everything fetched before is kept. Paste a token to connect again.</p>}
              <TokenSteps guide={data.guide} />
              <label className="block space-y-1.5 text-sm font-medium text-charcoal">
                <span>Access token</span>
                <TokenField value={token} onChange={setToken} />
                <span className="block text-[12px] font-normal text-charcoal/55">It is stored locked, and is never shown again or sent to any browser.</span>
              </label>
              <Button type="submit" disabled={Boolean(busy) || token.trim().length < 20}><Plug size={15} />{busy === 'connect' ? 'Connecting...' : 'Connect Meta'}</Button>
            </form>
          )}

          {live && (
            <>
              {meta.state === 'problem' && (
                <p className="flex items-start gap-2.5 rounded-lg bg-[#D9B66F]/20 px-3.5 py-3 text-sm text-charcoal" role="alert">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <span>{meta.checkMessage || 'The last check of this connection failed.'}</span>
                </p>
              )}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Fact label="Connected as">{meta.account?.name || '-'}</Fact>
                <Fact label="Meta app">{meta.app?.name || meta.app?.id || '-'}</Fact>
                <Fact label="Token">{tokenLine(meta)}</Fact>
                <Fact label="Last checked">{dateTime(meta.checkedAt) || '-'}</Fact>
              </div>
              {meta.connectedAt && <p className="text-[12.5px] text-charcoal/55">Connected on {dateTime(meta.connectedAt)}{meta.connectedByName ? ` by ${meta.connectedByName}` : ''}.</p>}

              <div className="flex flex-col gap-3 rounded-xl border border-[#D8E3DC] bg-[#EFF4F0] px-4 py-3.5 sm:flex-row sm:items-center">
                <p className="min-w-0 flex-1 text-sm text-charcoal"><strong>Add your lead forms.</strong> Every lead filled in an added form comes into the CRM by itself, with the ad it came from. Say what each form is for (Sales, Hiring, Other), and pause or remove it at any time.</p>
                <Link to="/admin/super/integrations/meta"><Button>Lead forms &amp; leads<ArrowRight size={15} /></Button></Link>
              </div>

              <div className="border-t border-cardline pt-4">
                <p className="mb-2.5 font-semibold text-charcoal">What the CRM can read</p>
                <CanRead items={meta.can || []} />
                {meta.notes?.length > 0 && <ul className="mt-3 space-y-1 text-[12.5px] text-charcoal/60">{meta.notes.map((note) => <li key={note}>{note}</li>)}</ul>}
              </div>

              <div className="grid gap-5 border-t border-cardline pt-4 lg:grid-cols-2">
                <AssetList title="Ad accounts" hint="Ads can be chosen only from the ticked accounts."
                  empty="This token has no ad account. In Meta Business Settings, assign the ad accounts to the system user, then click Check now."
                  rows={meta.adAccounts} picked={accounts} onToggle={toggle(accounts, setAccounts)} disabled={Boolean(busy)}
                  line={(row) => [row.accountId && `ID ${row.accountId}`, row.currency, row.timezone, row.business?.name].filter(Boolean).join(' · ')} />
                <AssetList title="Facebook Pages" hint="The Pages the token can reach. Leads are read through the Page an ad runs on."
                  empty="This token has no Page. In Meta Business Settings, assign the Pages to the system user, then click Check now."
                  rows={meta.pages} picked={pages} onToggle={toggle(pages, setPages)} disabled={Boolean(busy)}
                  line={(row) => [`ID ${row.id}`, row.category].filter(Boolean).join(' · ')} />
              </div>
              {selectionChanged && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button disabled={Boolean(busy)} onClick={saveSelection}>{busy === 'assets' ? 'Saving...' : 'Save selection'}</Button>
                  <Button variant="outline" disabled={Boolean(busy)} onClick={() => { setAccounts(usedIds(meta.adAccounts)); setPages(usedIds(meta.pages)); }}>Undo</Button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {data && (
        <section className="rounded-xl border border-dashed border-cardline bg-white px-4 py-5 sm:px-6" aria-label="WhatsApp">
          <h2 className="flex flex-wrap items-center gap-2.5 font-display text-lg font-bold text-charcoal"><MessageCircle size={18} aria-hidden="true" />WhatsApp<span className="rounded-full bg-charcoal/10 px-2.5 py-0.5 font-sans text-[11px] font-semibold text-charcoal/70">Coming later</span></h2>
          <p className="mt-1 max-w-2xl text-sm text-charcoal/60">WhatsApp will be connected here after Meta. It uses the same Meta account.</p>
        </section>
      )}

      <Modal open={replacing} onClose={() => !busy && setReplacing(false)} title="Replace the access token">
        <form onSubmit={connect} className="space-y-4">
          <p className="text-sm text-charcoal/75">Paste the new token. The old one is replaced only if Meta accepts the new one. Your ticked ad accounts and Pages stay as they are.</p>
          <TokenField value={token} onChange={setToken} autoFocus />
          {error && <p className="text-sm text-[#8C3B2E]" role="alert">{error}</p>}
          <div className="flex justify-end gap-2 border-t border-cardline pt-4">
            <Button variant="outline" onClick={() => setReplacing(false)} disabled={Boolean(busy)}>Cancel</Button>
            <Button type="submit" disabled={Boolean(busy) || token.trim().length < 20}>{busy === 'connect' ? 'Checking...' : 'Replace token'}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={disconnecting} onClose={() => !busy && setDisconnecting(false)} title="Disconnect Meta">
        <div className="space-y-5">
          <p className="text-sm text-charcoal">Disconnect Meta? The saved token is removed and nothing new is read from Meta until you connect again. Everything fetched so far is kept.</p>
          {error && <p className="text-sm text-[#8C3B2E]" role="alert">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDisconnecting(false)} disabled={Boolean(busy)}>Back</Button>
            <Button variant="danger" onClick={disconnect} disabled={Boolean(busy)}><Unplug size={15} />{busy === 'disconnect' ? 'Disconnecting...' : 'Disconnect'}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
