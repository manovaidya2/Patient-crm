import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Coffee, Utensils } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { formatClock } from '../constants.js';
import { actMyDay, hoursText, loadMyDay, useMyDay } from './myDay.js';

const BREAKS = {
  lunch: { icon: Utensils, title: 'You are on lunch', word: 'lunch', end: 'lunch-end', button: 'End lunch', from: 'lunchOut', soFar: 'lunchMinutesSoFar', allowed: 'lunchMinutes' },
  tea: { icon: Coffee, title: 'You are on a tea break', word: 'tea break', end: 'tea-end', button: 'End tea break', from: 'teaOut', soFar: 'teaMinutesSoFar', allowed: 'teaMinutes' },
};

// The lock of a lunch or a tea break (asked 2026-12-19): from Start lunch / Tea break the whole panel is covered and
// nothing behind it can be used until the person ends the break. It comes back after a reload and on every other
// tab or device of the same login, because the break lives on the server. Mounted once in each staff layout.
export default function BreakLock() {
  const { data, passed } = useMyDay();
  const { user, logout } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [holder] = useState(() => { const node = document.createElement('div'); node.setAttribute('data-break-lock', ''); return node; });
  const button = useRef(null);
  const kind = data?.enabled && BREAKS[data.state] ? data.state : '';

  // While the lock is up: the page behind cannot be scrolled, clicked or reached with the keyboard.
  useEffect(() => {
    if (!kind) return undefined;
    document.body.appendChild(holder);
    const others = [...document.body.children].filter((node) => node !== holder && !node.inert);
    others.forEach((node) => { node.inert = true; });
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    button.current?.focus();
    return () => {
      others.forEach((node) => { node.inert = false; });
      document.body.style.overflow = overflow;
      holder.remove();
    };
  }, [kind, holder]);
  useEffect(() => { setError(''); }, [kind]);

  if (!kind) return null;
  const item = BREAKS[kind];
  const Icon = item.icon;
  const minutes = (data[item.soFar] || 0) + passed;
  const allowed = Number(data.rules?.[item.allowed]) || 0;
  const over = allowed > 0 && minutes > allowed;
  const end = async () => {
    setBusy(true); setError('');
    try { await actMyDay(item.end); }
    catch (err) { setError(err.response?.data?.message || `The ${item.word} could not be ended. Check the connection and try again.`); loadMyDay(); }
    finally { setBusy(false); }
  };

  return createPortal(
    <div role="dialog" aria-modal="true" aria-labelledby="break-lock-title" aria-describedby="break-lock-text" className="fixed inset-0 z-[3000] flex items-center justify-center overflow-y-auto bg-teal-950/90 p-4 backdrop-blur-md">
      <div className="w-full max-w-md rounded-3xl bg-white px-6 py-8 text-center shadow-2xl sm:px-10 sm:py-10">
        <span className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full ${over ? 'bg-[#FFF1E6] text-[#C2410C]' : 'bg-[#FBF0DC] text-[#B7791F]'}`}><Icon size={30} aria-hidden="true" /></span>
        <h2 id="break-lock-title" className="mt-4 font-display text-2xl font-bold text-charcoal">{item.title}</h2>
        <p className="mt-1 text-sm text-charcoal/60">{user?.name ? `${user.name} · ` : ''}started at {formatClock(data.mark?.[item.from])}</p>

        <p className={`mt-6 text-5xl font-bold tabular-nums ${over ? 'text-[#C2410C]' : 'text-charcoal'}`} aria-live="polite">{hoursText(minutes)}</p>
        {allowed > 0 && (
          <>
            <div className="mx-auto mt-4 h-2 max-w-[16rem] overflow-hidden rounded-full bg-[#F1EBDD]" aria-hidden="true"><div className={`h-full rounded-full ${over ? 'bg-[#C2410C]' : 'bg-[#D9A441]'}`} style={{ width: `${Math.min(100, (minutes / allowed) * 100)}%` }} /></div>
            <p className={`mt-2 text-sm font-semibold ${over ? 'text-[#C2410C]' : 'text-charcoal/60'}`}>{over ? `${minutes - allowed} min over the ${allowed} min allowed` : `${allowed} min allowed`}</p>
          </>
        )}

        <button ref={button} type="button" disabled={busy} onClick={end} className="mt-7 w-full rounded-2xl bg-[#F97316] px-5 py-3.5 text-base font-bold text-white shadow-card hover:bg-[#EA6A0C] focus:outline-none focus-visible:ring-4 focus-visible:ring-[#F97316]/40 disabled:opacity-60">
          {busy ? 'Saving...' : item.button}
        </button>
        {error && <p role="alert" className="mt-3 text-sm font-semibold text-[#C2410C]">{error}</p>}
        <p id="break-lock-text" className="mt-4 text-[13px] leading-relaxed text-charcoal/55">Your working time is paused at {hoursText(data.workMinutes)}. The screen stays locked until you press {item.button}.</p>
        <button type="button" onClick={logout} disabled={busy} className="mt-3 text-[13px] font-semibold text-charcoal/50 underline-offset-2 hover:text-charcoal hover:underline">Log out (the {item.word} keeps running)</button>
      </div>
    </div>,
    holder,
  );
}
