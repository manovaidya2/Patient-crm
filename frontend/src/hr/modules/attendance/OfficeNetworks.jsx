import { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw, Trash2, Wifi, WifiOff } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import { Field, Notice, Panel, inputClass } from '../../components/HrUi.jsx';
import { formatStamp } from '../../constants.js';
import { errorText } from '../../useHr.js';

// Office networks (asked 2026-12-17): Start day and End day only from the office WiFi, except on a work-from-home day.
// A web page cannot read the WiFi name, so a network is saved by the internet address it goes out with: the HR Admin
// sits on each office WiFi and presses "Add this network". The rule is switched on only after the networks are saved.
// Shown in Super Admin settings (Business Systems page); only the Super Admin can change it.
export default function OfficeNetworks({ locked = false }) {
  const [data, setData] = useState(null);
  const [name, setName] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(() => api.get('/hr/networks', { skipCache: true }).then(({ data: body }) => { setData(body); setError(''); })
    .catch((err) => setError(errorText(err, 'The office networks could not be loaded.'))), []);
  useEffect(() => { load(); }, [load]);

  const run = async (call, done) => {
    setBusy(true); setError(''); setNotice('');
    try { const { data: body } = await call(); setData(body); setNotice(done); return true; } catch (err) { setError(errorText(err)); return false; } finally { setBusy(false); }
  };
  const add = async (event) => {
    event.preventDefault();
    if (await run(() => api.post('/hr/networks', { name, ip: typed.trim() }), `"${name.trim()}" saved.`)) { setName(''); setTyped(''); }
  };

  if (!data) return <Panel title="Office networks">{error ? <Notice tone="error">{error}</Notice> : <p className="text-sm text-charcoal/55">Loading...</p>}</Panel>;
  const { here } = data;
  return (
    <Panel title="Office networks" hint="Start day and End day of every staff login can be allowed only from the office WiFi. On a work-from-home day (marked by HR in Attendance & Leave) any network works. Lunch works from anywhere.">
      <div className="space-y-4">
        <div className={`flex flex-wrap items-center gap-2 rounded-xl border px-3.5 py-3 text-sm ${here.match ? 'border-[#CFE3D5] bg-[#EAF4ED]' : 'border-cardline bg-white'}`}>
          {here.match ? <Wifi size={16} className="text-[#1F6B41]" aria-hidden="true" /> : <WifiOff size={16} className="text-charcoal/50" aria-hidden="true" />}
          <span>Your network right now: <b className="tabular-nums">{here.shown || 'unknown'}</b>{here.match ? <> · this is <b>{here.match}</b></> : ' · not saved as an office network'}</span>
          <button type="button" onClick={load} className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline"><RefreshCw size={12} aria-hidden="true" />Check again</button>
        </div>
        {here.private && <Notice tone="warn">This address belongs to a computer or local network, not to the internet. That happens when the CRM runs on this computer (localhost). For the real office WiFi, open the CRM through its internet link. To test here, type {here.ip} in Address.</Notice>}

        {data.networks.length > 0 ? (
          <ul className="divide-y divide-[#F0E8D8] rounded-xl border border-cardline bg-white px-3.5">
            {data.networks.map((n) => (
              <li key={n.key} className="flex flex-wrap items-center gap-2 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-sm font-bold text-charcoal">{n.name}{here.key === n.key && <Badge tone="green">You are on it</Badge>}{n.local && <Badge tone="amber">Local test address</Badge>}</p>
                  <p className="text-xs text-charcoal/60"><span className="tabular-nums">{n.shown}</span>{n.addedByName ? ` · added by ${n.addedByName}, ${formatStamp(n.addedAt)}` : ''}</p>
                </div>
                {!locked && <button type="button" disabled={busy} aria-label={`Remove ${n.name}`} title="Remove" onClick={() => run(() => api.delete(`/hr/networks/${encodeURIComponent(n.key)}`), `"${n.name}" removed.`)} className="rounded-md p-1.5 text-charcoal/45 hover:bg-[#FBECE9] hover:text-[#8C3B2E] disabled:opacity-50"><Trash2 size={15} /></button>}
              </li>
            ))}
          </ul>
        ) : <p className="rounded-xl border border-dashed border-cardline px-4 py-5 text-center text-sm text-charcoal/55">No office network saved yet.</p>}

        {!locked && (
          <form onSubmit={add} className="grid gap-3 rounded-xl border border-cardline bg-offwhite-100/60 p-3.5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <Field label="Name" required><input className={inputClass} required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Office WiFi 1" /></Field>
            <Field label="Address" hint="Leave empty to save the network you are on now."><input className={inputClass} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={here.ip || 'e.g. 49.36.112.20'} /></Field>
            <Button type="submit" disabled={busy || !name.trim()}><Plus size={14} />{typed.trim() ? 'Add this address' : 'Add this network'}</Button>
          </form>
        )}

        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-cardline bg-white px-3.5 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-charcoal">Start day and End day only from these networks</p>
            <p className="text-xs text-charcoal/60">{data.on ? 'On: staff away from the office WiFi cannot start or end the day, unless HR marked work from home.' : 'Off: staff can start and end the day from any network.'}</p>
          </div>
          <Badge tone={data.on ? 'green' : 'inactive'}>{data.on ? 'On' : 'Off'}</Badge>
          {!locked && <Button size="sm" variant={data.on ? 'outline' : 'primary'} disabled={busy || (!data.on && !data.networks.length)} onClick={() => run(() => api.post('/hr/networks/switch', { on: !data.on }), data.on ? 'Switched off: any network works.' : 'Switched on: only the office networks.')}>{data.on ? 'Switch off' : 'Switch on'}</Button>}
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        {notice && <Notice tone="good">{notice}</Notice>}
      </div>
    </Panel>
  );
}
