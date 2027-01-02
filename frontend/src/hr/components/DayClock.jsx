import { useState } from 'react';
import { CheckCircle2, Coffee, House, LogIn, LogOut, Play, Utensils, WifiOff } from 'lucide-react';
import { ATTENDANCE_CODES, formatClock } from '../constants.js';
import MyLeaves from './MyLeaves.jsx';
import { actMyDay, hoursText as hours, loadMyDay, useMyDay } from './myDay.js';

const TAG = { L: 'bg-[#FBF0DC] text-[#7C5B2E]', H: 'bg-[#FDE2E1] text-[#9F1D1D]', A: 'bg-[#FDE2E1] text-[#9F1D1D]' };

// My day, on top of every staff member's own panel (Operation, HR ...): Start day, Start lunch, End lunch, Tea break
// (once, after the lunch), End day. Working time runs from Start, stops during the lunch and the tea break and ends
// at End day. During a break the whole screen is locked by BreakLock.jsx (mounted once in each layout). The times are the server's; what the day
// counts as (on time, Short leave, Half day) comes from the attendance rules in HR Settings, and the widget says so
// before a press is confirmed. HR sees everything in Attendance & Leave. Hidden for the Super Admin, for logins
// that are not staff, and while the HR system is switched off.
// "My leaves" sits next to it (asked 2026-12-17), so every staff panel has both.
export default function DayClock({ dark = false }) {
  return (
    <div className="flex max-w-full flex-wrap items-center justify-center gap-2">
      <DayPill dark={dark} />
      <MyLeaves dark={dark} />
    </div>
  );
}

function DayPill({ dark = false }) {
  const { data, passed } = useMyDay();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(''); // '' | 'start' | 'end'
  const [error, setError] = useState('');

  if (!data?.enabled) return null;
  const { mark, state } = data;
  const working = data.workMinutes + (state === 'working' ? passed : 0);
  const atLunch = data.lunchMinutesSoFar + (state === 'lunch' ? passed : 0);
  const atTea = (data.teaMinutesSoFar || 0) + (state === 'tea' ? passed : 0);
  const fullDay = data.rules.fullDayHours;
  const act = async (kind) => {
    setBusy(true); setError('');
    try { await actMyDay(kind); setConfirm(''); }
    catch (err) { setError(err.response?.data?.message || 'This could not be saved. Try again.'); loadMyDay(); }
    finally { setBusy(false); }
  };
  // A press that would cost something (Short leave, Half day, Absent) is confirmed first, with the reason.
  const press = (kind) => {
    const effect = kind === 'start' ? data.ifStartNow : data.ifEndNow;
    if (kind === 'end' || (effect && effect.code !== 'P')) { setError(''); setConfirm(kind); } else act(kind);
  };

  const shell = dark ? 'border-offwhite-100/20 bg-teal-900 text-offwhite-100' : 'border-cardline bg-white text-charcoal shadow-card';
  const sub = dark ? 'text-teal-100/70' : 'text-charcoal/55';
  const ghost = dark ? 'hover:bg-teal-800' : 'hover:bg-offwhite-200';
  const tag = mark && TAG[mark.code] && <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${TAG[mark.code]}`} title={mark.note || ''}>{ATTENDANCE_CODES[mark.code]}</span>;
  const effect = confirm === 'start' ? data.ifStartNow : confirm === 'end' ? data.ifEndNow : null;

  return (
    <div className={`flex max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-2xl border py-1 pl-3 pr-1 text-xs sm:rounded-full ${shell}`} role="group" aria-label="My day">
      {confirm ? (
        <>
          <span className="max-w-[22rem] py-1 leading-snug">
            {effect && effect.code !== 'P'
              ? <><b className="text-[#C2410C]">{confirm === 'start' ? 'Starting' : 'Ending'} now counts as {ATTENDANCE_CODES[effect.code]}.</b> <span className={sub}>{effect.note}</span></>
              : effect?.shortHours
                ? <><b className="text-[#C2410C]">You worked {hours(working)}, less than {fullDay} hours.</b> <span className={sub}>If you end now, HR sees this day as under {fullDay} hours.</span></>
                : <>End your day now? <span className={sub}>Worked {hours(working)}.</span></>}
          </span>
          <button type="button" disabled={busy} onClick={() => act(confirm)} className="rounded-full bg-sage px-3 py-1.5 font-bold text-white hover:bg-[#56695D] disabled:opacity-60">{busy ? 'Saving...' : confirm === 'start' ? 'Yes, start' : 'Yes, end'}</button>
          <button type="button" disabled={busy} onClick={() => setConfirm('')} className={`rounded-full px-2.5 py-1.5 font-semibold ${ghost}`}>No</button>
        </>
      ) : (
        <>
          {state === 'not_started' && <>
            <span className={`whitespace-nowrap ${sub}`}>{data.offToday || `Shift ${formatClock(data.shiftStart)}, on time until ${formatClock(data.cutoffs.onTimeUntil)}`}</span>
            <button type="button" disabled={busy} onClick={() => press('start')} className="inline-flex items-center gap-1.5 rounded-full bg-[#F97316] px-3 py-1.5 font-bold text-white hover:bg-[#EA6A0C] disabled:opacity-60">
              <LogIn size={13} aria-hidden="true" />{busy ? 'Saving...' : 'Start day'}
            </button>
          </>}
          {state === 'working' && <>
            <span className="whitespace-nowrap"><span className="mr-1 inline-block h-2 w-2 rounded-full bg-[#2F7D55]" aria-hidden="true" />Working <b className="tabular-nums">{hours(working)}</b> <span className={sub}>· since {formatClock(mark.inTime)}</span></span>
            {tag}
            {!mark.lunchOut && <button type="button" disabled={busy} onClick={() => act('lunch-start')} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-bold disabled:opacity-60 ${dark ? 'border-offwhite-100/30 hover:bg-teal-800' : 'border-cardline hover:bg-offwhite-200'}`}><Utensils size={13} aria-hidden="true" />Start lunch</button>}
            {data.canTea && <button type="button" disabled={busy} onClick={() => act('tea-start')} title={`One tea break a day, after lunch. ${data.rules.teaMinutes} min allowed.`} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-bold disabled:opacity-60 ${dark ? 'border-offwhite-100/30 hover:bg-teal-800' : 'border-cardline hover:bg-offwhite-200'}`}><Coffee size={13} aria-hidden="true" />Tea break</button>}
            <button type="button" disabled={busy} onClick={() => press('end')} className="inline-flex items-center gap-1.5 rounded-full bg-sage px-3 py-1.5 font-bold text-white hover:bg-[#56695D] disabled:opacity-60"><LogOut size={13} aria-hidden="true" />End day</button>
          </>}
          {state === 'lunch' && <>
            <span className="whitespace-nowrap"><Utensils size={13} aria-hidden="true" className="mr-1 inline text-[#B7791F]" />On lunch <b className={`tabular-nums ${atLunch > data.rules.lunchMinutes ? 'text-[#C2410C]' : ''}`}>{hours(atLunch)}</b> <span className={sub}>· {data.rules.lunchMinutes} min allowed · work paused at {hours(working)}</span></span>
            <button type="button" disabled={busy} onClick={() => act('lunch-end')} className="inline-flex items-center gap-1.5 rounded-full bg-[#F97316] px-3 py-1.5 font-bold text-white hover:bg-[#EA6A0C] disabled:opacity-60"><Play size={13} aria-hidden="true" />{busy ? 'Saving...' : 'End lunch'}</button>
            <button type="button" disabled={busy} onClick={() => press('end')} className={`rounded-full px-2.5 py-1.5 font-semibold ${ghost}`}>End day</button>
          </>}
          {state === 'tea' && <>
            <span className="whitespace-nowrap"><Coffee size={13} aria-hidden="true" className="mr-1 inline text-[#B7791F]" />On tea break <b className={`tabular-nums ${atTea > data.rules.teaMinutes ? 'text-[#C2410C]' : ''}`}>{hours(atTea)}</b> <span className={sub}>· {data.rules.teaMinutes} min allowed · work paused at {hours(working)}</span></span>
            <button type="button" disabled={busy} onClick={() => act('tea-end')} className="inline-flex items-center gap-1.5 rounded-full bg-[#F97316] px-3 py-1.5 font-bold text-white hover:bg-[#EA6A0C] disabled:opacity-60"><Play size={13} aria-hidden="true" />{busy ? 'Saving...' : 'End tea break'}</button>
          </>}
          {state === 'ended' && (
            <span className="flex flex-wrap items-center gap-1.5 py-1 pr-2"><CheckCircle2 size={14} aria-hidden="true" className="text-[#2F7D55]" /><span className="whitespace-nowrap">{formatClock(mark.inTime)} – {formatClock(mark.outTime)}</span><span className={`whitespace-nowrap ${sub}`}>· worked {hours(working)}{atLunch ? `, lunch ${hours(atLunch)}` : ''}{atTea ? `, tea ${hours(atTea)}` : ''}</span>{mark.flags?.includes('short_hours') && <span className="rounded-full bg-[#FDE2E1] px-2 py-0.5 text-[11px] font-bold text-[#9F1D1D]">Under {fullDay} hours</span>}{tag}</span>
          )}
        </>
      )}
      {/* Office WiFi (asked 2026-12-17): a work-from-home day, or a warning before Start / End is pressed elsewhere. */}
      {data.place?.wfh && state !== 'ended' && <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#EFE9FA] px-2 py-0.5 text-[11px] font-bold text-[#4C2F8F]"><House size={12} aria-hidden="true" />Work from home today</span>}
      {data.place && !data.place.ok && state !== 'ended' && <span className="inline-flex items-center gap-1 whitespace-nowrap pr-2 text-[11px] font-bold text-[#C2410C]" title="Start day and End day work only on the office WiFi"><WifiOff size={12} aria-hidden="true" />Not on the office WiFi</span>}
      {error && <span role="alert" className="max-w-[18rem] pr-2 font-semibold leading-snug text-[#C2410C]">{error}</span>}
    </div>
  );
}
