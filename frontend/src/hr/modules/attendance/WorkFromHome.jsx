import { useCallback, useEffect, useState } from 'react';
import { House, Trash2 } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import { useHrLive } from '../../useHrLive.js';
import PersonSelect from '../../components/PersonSelect.jsx';
import { Empty, Field, Loading, Notice, Panel, inputClass } from '../../components/HrUi.jsx';
import { formatDay, todayDay } from '../../constants.js';
import { errorText } from '../../useHr.js';

const blank = () => ({ person: '', from: todayDay(), to: todayDay(), note: '' });

// Work from home (asked 2026-12-17): HR marks the days a person works from home. On those days Start day and End day
// work from any network, even when "Office network only" is on (HR Settings > Office networks).
// ?person: that person only (personId fills the form; profileId, their HR record, picks their days).
export default function WorkFromHome({ personId = '', profileId = '' }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(() => ({ ...blank(), person: personId }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(() => api.get('/hr/attendance/wfh', { skipCache: true }).then(({ data: body }) => { setData(body); setError(''); })
    .catch((err) => setError(errorText(err, 'Work from home could not be loaded.'))), []);
  useEffect(() => { load(); }, [load]);
  useHrLive(() => { load(); }, ['attendance']);

  const save = async (event) => {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      const { data: body } = await api.post('/hr/attendance/wfh', form);
      const parts = [`${body.added} day${body.added === 1 ? '' : 's'} marked as work from home`];
      if (body.already) parts.push(`${body.already} already marked`);
      if (body.skipped) parts.push(`${body.skipped} weekly off or holiday left out`);
      setNotice(`${parts.join(', ')}.`);
      setForm({ ...blank(), person: personId });
      await load();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  const remove = async (row) => {
    setBusy(true); setError(''); setNotice('');
    try { await api.delete(`/hr/attendance/wfh/${row.id}`); setNotice(`${row.employeeName}: ${formatDay(row.date)} removed.`); await load(); }
    catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };

  if (!data && !error) return <Loading>Loading work from home...</Loading>;
  const days = (data?.days || []).filter((d) => !personId || d.profileId === profileId);
  const coming = days.filter((d) => d.date >= data.today);
  const past = days.filter((d) => d.date < data.today).reverse();
  const list = (rows) => (
    <ul className="-my-1 divide-y divide-[#F0E8D8]">
      {rows.map((row) => (
        <li key={row.id} className="flex items-center gap-3 py-2.5">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-charcoal">{row.employeeName} <span className="font-normal text-charcoal/65">· {formatDay(row.date, { weekday: 'short', day: 'numeric', month: 'short' })}{row.date === data.today ? ' (today)' : ''}</span></p>
            <p className="text-xs text-charcoal/55">{[row.note, row.byName ? `marked by ${row.byName}` : ''].filter(Boolean).join(' · ')}</p>
          </div>
          <button type="button" disabled={busy} aria-label={`Remove work from home of ${row.employeeName} on ${row.date}`} title="Remove" onClick={() => remove(row)} className="rounded-md p-1.5 text-charcoal/45 hover:bg-[#FBECE9] hover:text-[#8C3B2E] disabled:opacity-50"><Trash2 size={15} /></button>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="space-y-5">
      <p className="text-sm text-charcoal/65">On a work-from-home day the person can press Start day and End day from any network. On other days, with "Office network only" on in HR Settings, only the office WiFi works.</p>
      {notice && <Notice tone="good">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      <Panel title="Mark work from home">
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1.4fr_auto] lg:items-end">
          <Field label="Person" required><PersonSelect value={form.person} onChange={(person) => setForm({ ...form, person })} required /></Field>
          <Field label="From" required><input type="date" className={inputClass} required value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value, to: e.target.value > form.to ? e.target.value : form.to })} /></Field>
          <Field label="To" required><input type="date" className={inputClass} required min={form.from} value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} /></Field>
          <Field label="Note"><input className={inputClass} maxLength={300} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Optional" /></Field>
          <Button type="submit" disabled={busy || !form.person}><House size={14} />{busy ? 'Saving...' : 'Mark'}</Button>
        </form>
      </Panel>
      <Panel title={`Today and coming${coming.length ? ` (${coming.length})` : ''}`}>{coming.length ? list(coming) : <Empty>No work-from-home day is coming up.</Empty>}</Panel>
      {past.length > 0 && <Panel title="Last 30 days">{list(past)}</Panel>}
    </div>
  );
}
