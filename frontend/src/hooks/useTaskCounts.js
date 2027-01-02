import { useEffect, useState } from 'react';
import api from '../api/axios.js';
import { getSocket } from '../api/socket.js';

// Open work per page for the signed-in role (GET /tasks/counts), shared by the sidebar badges and the
// "Your pending work" strip: one request however many places show it. Changes come live (tasks:changed) and on every
// page change; the 2-minute timer is only a safety net for a page whose live link dropped.
const STORE = 'crm_task_counts';
const saved = () => { try { return JSON.parse(sessionStorage.getItem(STORE) || '{}'); } catch { return {}; } };
let counts = saved();
let timer = null;
let inFlight = null;
const listeners = new Set();
const publish = () => listeners.forEach((listener) => listener(counts));

export const refreshTaskCounts = async () => {
  if (inFlight) return inFlight;
  inFlight = api.get('/tasks/counts', { skipCache: true })
    .then(({ data }) => { counts = data.counts || {}; try { sessionStorage.setItem(STORE, JSON.stringify(counts)); } catch { /* optional */ } publish(); })
    .catch(() => { /* badges are optional */ })
    .finally(() => { inFlight = null; });
  return inFlight;
};

// `enabled` false: a login of another business system (HR ...), which has no Operation work to count.
export default function useTaskCounts(refreshKey, enabled = true) {
  const [value, setValue] = useState(counts);
  useEffect(() => {
    if (!enabled) return undefined;
    listeners.add(setValue);
    if (!timer) timer = window.setInterval(refreshTaskCounts, 2 * 60000);
    // Live: a save that changes pending work refreshes the badges (not only on the timer).
    const socket = getSocket();
    socket.on('tasks:changed', refreshTaskCounts);
    return () => {
      socket.off('tasks:changed', refreshTaskCounts);
      listeners.delete(setValue);
      if (!listeners.size && timer) { window.clearInterval(timer); timer = null; counts = {}; }
    };
  }, [enabled]);
  // Refresh on mount and whenever the caller's key changes (e.g. the page the user moved to).
  useEffect(() => { if (enabled) refreshTaskCounts(); }, [refreshKey, enabled]);
  return enabled ? value : {};
}
