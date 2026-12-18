import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../../../api/axios.js';
import { errorText } from '../../useHr.js';

// Small pieces shared by the joining pages (Onboarding & TRP, Training, Performance & Growth).

// The open tab, kept in the page address (?tab=...).
export function useTab(keys, fallback) {
  const [params, setParams] = useSearchParams();
  const value = keys.includes(params.get('tab')) ? params.get('tab') : fallback;
  const setValue = (key) => { const next = new URLSearchParams(params); next.set('tab', key); setParams(next, { replace: true }); };
  return [value, setValue, params];
}

// GET a URL, with reload. Returns { data, error, reload }.
export function useLoad(url) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const reload = useCallback(() => api.get(url, { skipCache: true })
    .then(({ data: body }) => { setData(body); setError(''); })
    .catch((err) => setError(errorText(err, 'This could not be loaded. Check the connection and reload.'))), [url]);
  useEffect(() => { setData(null); reload(); }, [reload]);
  return { data, error, reload };
}

// Runs a save: busy flag, error text, and a message on success.
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const run = async (request, success) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const { data } = await request();
      const message = typeof success === 'function' ? success(data) : success;
      if (message || data?.message) setNotice(message || data.message);
      return data || true;
    } catch (err) { setError(errorText(err)); return null; } finally { setBusy(false); }
  };
  return { busy, error, notice, setError, setNotice, run };
}

// Five buttons 1..5 (the sample's rating buttons). value: number | undefined.
const LABELS = { 1: 'Poor or red flag', 2: 'Below expectation', 3: 'Meets', 4: 'Good', 5: 'Excellent' };
export function Rating({ value, onChange, disabled = false, label }) {
  return (
    <div className="flex gap-1" role="radiogroup" aria-label={label}>
      {[1, 2, 3, 4, 5].map((n) => {
        const on = Number(value) === n;
        const tone = on ? (n <= 2 ? 'border-[#C2410C] bg-[#C2410C] text-white' : n >= 4 ? 'border-[#2F7D55] bg-[#2F7D55] text-white' : 'border-teal-700 bg-teal-700 text-white') : 'border-cardline bg-white text-charcoal/75 enabled:hover:border-sage/60';
        return (
          <button key={n} type="button" role="radio" aria-checked={on} title={LABELS[n]} disabled={disabled}
            onClick={() => onChange(on ? null : n)}
            className={`h-8 w-8 rounded-lg border font-display text-[13px] font-bold tabular-nums transition disabled:cursor-not-allowed disabled:opacity-60 ${tone}`}>{n}</button>
        );
      })}
    </div>
  );
}

// A score as a coloured number: green 85+, amber 65+, red below; grey when there is no data.
export function ScorePill({ value, suffix = '%' }) {
  if (value === null || value === undefined) return <span className="inline-flex min-w-[46px] justify-center rounded-lg bg-[#F3EEE2] px-2 py-0.5 text-[13px] font-bold text-charcoal/45">No data</span>;
  const tone = value >= 85 ? 'bg-[#E6F2EA] text-[#1F6B41]' : value >= 65 ? 'bg-[#FBF0DC] text-[#7C5B2E]' : 'bg-[#FDE2E1] text-[#9F1D1D]';
  return <span className={`inline-flex min-w-[46px] justify-center rounded-lg px-2 py-0.5 font-display text-[13px] font-bold tabular-nums ${tone}`}>{value}{suffix}</span>;
}

export const TONE_BADGE = { good: 'green', warn: 'amber', bad: 'danger', '': 'default' };
