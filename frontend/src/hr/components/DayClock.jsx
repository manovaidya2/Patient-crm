import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, LogIn, LogOut } from 'lucide-react';
import api from '../../api/axios.js';
import { formatClock } from '../constants.js';

// Start day / End day for every staff member, on top of their own panel (Operation, HR ...). The time is the
// server's; HR sees it in Attendance & Leave and can correct it. Hidden for the Super Admin, for logins that are not
// staff, and while the Super Admin has the HR system switched off.
export default function DayClock({ dark = false }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => api.get('/hr/self/today', { skipCache: true })
    .then(({ data: body }) => setData(body))
    .catch(() => setData(null)), []);
  useEffect(() => {
    load();
    // A new day (or HR's correction) shows without a reload.
    const timer = window.setInterval(load, 5 * 60 * 1000);
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', onFocus); };
  }, [load]);

  if (!data?.enabled) return null;
  const mark = data.mark;
  const started = Boolean(mark?.inTime);
  const ended = Boolean(mark?.outTime);
  const act = async (kind) => {
    setBusy(true); setError('');
    try { const { data: body } = await api.post(`/hr/self/${kind}`); setData(body); setConfirmEnd(false); }
    catch (err) { setError(err.response?.data?.message || 'This could not be saved. Try again.'); load(); }
    finally { setBusy(false); }
  };

  const shell = dark ? 'border-offwhite-100/20 bg-teal-900 text-offwhite-100' : 'border-cardline bg-white text-charcoal shadow-card';
  const sub = dark ? 'text-teal-100/70' : 'text-charcoal/55';
  const late = mark?.code === 'L';

  return (
    <div className={`flex max-w-full items-center gap-2 rounded-full border py-1 pl-3 pr-1 text-xs ${shell}`} role="group" aria-label="My day">
      {!started && <>
        <span className={`hidden whitespace-nowrap sm:inline ${sub}`}>{data.offToday || `Shift ${formatClock(data.shiftStart)}`}</span>
        <button type="button" disabled={busy} onClick={() => act('start')} className="inline-flex items-center gap-1.5 rounded-full bg-[#F97316] px-3 py-1.5 font-bold text-white hover:bg-[#EA6A0C] disabled:opacity-60">
          <LogIn size={13} aria-hidden="true" />{busy ? 'Saving...' : 'Start day'}
        </button>
      </>}
      {started && !ended && <>
        <span className="whitespace-nowrap">Started <b>{formatClock(mark.inTime)}</b>{late && <span className="ml-1 font-bold text-[#C2410C]">Late</span>}</span>
        {!confirmEnd ? (
          <button type="button" disabled={busy} onClick={() => setConfirmEnd(true)} className="inline-flex items-center gap-1.5 rounded-full bg-sage px-3 py-1.5 font-bold text-white hover:bg-[#56695D] disabled:opacity-60"><LogOut size={13} aria-hidden="true" />End day</button>
        ) : (
          <span className="flex items-center gap-1">
            <span className={`whitespace-nowrap ${sub}`}>End now?</span>
            <button type="button" disabled={busy} onClick={() => act('end')} className="rounded-full bg-sage px-2.5 py-1.5 font-bold text-white hover:bg-[#56695D] disabled:opacity-60">{busy ? 'Saving...' : 'Yes, end'}</button>
            <button type="button" disabled={busy} onClick={() => setConfirmEnd(false)} className={`rounded-full px-2.5 py-1.5 font-semibold ${dark ? 'hover:bg-teal-800' : 'hover:bg-offwhite-200'}`}>No</button>
          </span>
        )}
      </>}
      {ended && (
        <span className="flex items-center gap-1.5 whitespace-nowrap pr-2"><CheckCircle2 size={14} aria-hidden="true" className="text-[#2F7D55]" />{formatClock(mark.inTime)} – {formatClock(mark.outTime)} <span className={sub}>· {mark.worked}</span></span>
      )}
      {error && <span role="alert" className="max-w-[16rem] truncate pr-2 font-semibold text-[#C2410C]" title={error}>{error}</span>}
    </div>
  );
}
