import { useEffect, useState, useSyncExternalStore } from 'react';
import api from '../../api/axios.js';

// My own day (GET /hr/self/today), read once and shared by everything that shows it: the day button on top of the
// panel (it is on the page twice, for desktop and for phone) and the lunch / tea break lock. One copy, so a press on
// one of them shows on all of them at once.
let state = { data: null, loadedAt: 0 };
let run = 0; // grows when the last reader leaves (log out), so an answer that comes late is thrown away
let loading = null;
let timer = null;
const listeners = new Set();

const take = (body, from) => {
  if (from !== run) return;
  state = { data: body, loadedAt: Date.now() };
  listeners.forEach((tell) => tell());
};
const onBreak = () => ['lunch', 'tea'].includes(state.data?.state);

// Reads the day again. A failed read keeps what is on the screen (a break lock must not open because the network blinked).
export const loadMyDay = () => {
  if (!loading) {
    const from = run;
    loading = api.get('/hr/self/today', { skipCache: true }).then(({ data: body }) => take(body, from)).catch(() => {}).finally(() => { loading = null; });
  }
  return loading;
};
// Start day, lunch, tea break, End day. Throws the server's error for the caller to show.
export const actMyDay = async (kind) => {
  const from = run;
  const { data: body } = await api.post(`/hr/self/${kind}`);
  take(body, from);
  return body;
};

// A new day, HR's correction and a passing cut-off show without a reload: every 5 minutes, every minute during a
// break (HR may end it from the register), and whenever the window is opened again.
const beat = () => { if (!document.hidden && Date.now() - state.loadedAt >= (onBreak() ? 60 : 300) * 1000 - 2000) loadMyDay(); };
const subscribe = (tell) => {
  listeners.add(tell);
  if (listeners.size === 1) {
    loadMyDay();
    timer = window.setInterval(beat, 30 * 1000);
    window.addEventListener('focus', loadMyDay);
  }
  return () => {
    listeners.delete(tell);
    if (listeners.size) return;
    window.clearInterval(timer);
    window.removeEventListener('focus', loadMyDay);
    run += 1; loading = null;
    state = { data: null, loadedAt: 0 };
  };
};

// { data, loadedAt, passed }: `passed` = whole minutes since the day was read, for the running clocks.
export function useMyDay() {
  const snapshot = useSyncExternalStore(subscribe, () => state);
  const [, setTick] = useState(0);
  useEffect(() => {
    const tick = window.setInterval(() => setTick((n) => n + 1), 20 * 1000);
    return () => window.clearInterval(tick);
  }, []);
  return { ...snapshot, passed: snapshot.loadedAt ? Math.max(0, Math.floor((Date.now() - snapshot.loadedAt) / 60000)) : 0 };
}

export const hoursText = (minutes) => { const m = Math.max(0, Math.round(minutes || 0)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; };
