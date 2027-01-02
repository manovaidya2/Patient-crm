import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../../../api/axios.js';
import { errorText } from '../../useHr.js';

// Small pieces shared by the ops pages (My Day, Floor Rounds, Task Verification, HR Scorecard, Activity Log).

// The open tab, kept in the page address (?tab=).
export function useTab(first) {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || first;
  const setTab = (key) => { const next = new URLSearchParams(params); if (key === first) next.delete('tab'); else next.set('tab', key); setParams(next, { replace: true }); };
  return [tab, setTab];
}

// GET a page's data; `reload()` fetches again. Errors come back as text.
export function useLoad(url, params) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const key = JSON.stringify(params || {});
  const reload = useCallback(() => api.get(url, { params, skipCache: true })
    .then(({ data: body }) => { setData(body); setError(''); return body; })
    .catch((err) => { setError(errorText(err, 'This could not be loaded. Check the connection and reload.')); return null; }), [url, key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { reload(); }, [reload]);
  return { data, error, reload, setData };
}

// Score colours: >= 85 on track, 65-84 needs attention, < 65 behind.
export const bandOf = (score) => (score === null || score === undefined ? { key: 'none', label: 'No data' } : score >= 85 ? { key: 'good', label: 'On track' } : score >= 65 ? { key: 'warn', label: 'Needs attention' } : { key: 'bad', label: 'Behind' });
const RING = { good: '#2F7D55', warn: '#D9A441', bad: '#C2410C', none: '#C9BFAD' };
const PILL = { good: 'bg-[#E6F2EA] text-[#1F6B41]', warn: 'bg-[#FBF0DC] text-[#7C5B2E]', bad: 'bg-[#FDE2E1] text-[#9F1D1D]', none: 'bg-[#F3EEE2] text-charcoal/60' };

export function ScoreRing({ score, size = 88, label }) {
  const b = bandOf(score);
  const r = (size - 10) / 2;
  const c = 2 * Math.PI * r;
  const shown = score === null || score === undefined ? 0 : Math.max(0, Math.min(100, score));
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }} role="img" aria-label={`${label ? `${label}: ` : ''}${score ?? 'no'} score, ${b.label}`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#EFE8D8" strokeWidth="7" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={RING[b.key]} strokeWidth="7" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - shown / 100)} />
      </svg>
      <span className="absolute font-display text-lg font-extrabold tabular-nums text-charcoal">{score ?? '—'}</span>
    </span>
  );
}
export const ScorePill = ({ score, suffix = '%' }) => {
  const b = bandOf(score);
  return <span className={`inline-flex min-w-[44px] justify-center rounded-md px-2 py-0.5 text-xs font-bold tabular-nums ${PILL[b.key]}`}>{score === null || score === undefined ? '—' : `${score}${suffix}`}</span>;
};
export const BandPill = ({ score }) => { const b = bandOf(score); return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${PILL[b.key]}`}>{b.label}</span>; };

// '2026-12-10T05:30:00Z' -> '10 Dec, 11:00 AM'
export const when = (value) => (value ? new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
// '14:05' -> '2:05 PM'
export const clock12 = (hhmm) => { const [h, m] = String(hhmm || '').split(':').map(Number); return Number.isFinite(h) ? `${h % 12 || 12}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` : ''; };
