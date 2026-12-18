import { useEffect, useRef, useState } from 'react';
import api from '../api/axios.js';
import { getSocket } from '../api/socket.js';
import { useAuth } from '../context/AuthContext.jsx';
import { HR_HOME } from './constants.js';

// Live HR: the server sends `hr:changed` over the app's socket whenever something in HR changes (services/live.js).
// Two things listen: the sidebar counts (what waits for this login, by menu page) and the pages that show requests
// and tasks, which read again without a page refresh.

// ---- the sidebar counts: one request shared by every badge ----
let counts = {};
let hints = {}; // what a count is made of, by page address (shown when the badge is pointed at)
let lastAt = 0;
let inFlight = null;
let timer = null;
let listening = false;
const listeners = new Set();
const publish = () => listeners.forEach((listener) => listener(counts));

export const refreshHrNavCounts = () => {
  if (inFlight) return inFlight;
  lastAt = Date.now();
  inFlight = api.get('/hr/nav-counts', { skipCache: true })
    // The server answers by page name ('approvals', 'my-day' ...); the menu is keyed by page address.
    .then(({ data }) => {
      counts = Object.fromEntries(Object.entries(data.counts || {}).map(([page, n]) => [`${HR_HOME}/${page}`, Number(n) || 0]));
      hints = Object.fromEntries(Object.entries(data.hints || {}).map(([page, text]) => [`${HR_HOME}/${page}`, String(text || '')]));
      publish();
    })
    .catch(() => { /* the counts are optional */ })
    .finally(() => { inFlight = null; });
  return inFlight;
};
const onChanged = () => { refreshHrNavCounts(); };
const start = () => {
  if (listening) return;
  listening = true;
  getSocket().on('hr:changed', onChanged);
  // If the live connection drops, the counts still catch up within a minute.
  timer = window.setInterval(refreshHrNavCounts, 60000);
};
const stop = () => {
  if (!listening || listeners.size) return;
  listening = false;
  getSocket().off('hr:changed', onChanged);
  window.clearInterval(timer); timer = null; counts = {};
};
window.addEventListener('crm:logout', () => { listening = false; if (timer) window.clearInterval(timer); timer = null; counts = {}; lastAt = 0; });

export const hrNavHint = (to) => hints[to] || '';

// { '/admin/hr/approvals': 3, ... } for the signed-in login.
export function useHrNavCounts() {
  const [value, setValue] = useState(counts);
  useEffect(() => {
    listeners.add(setValue);
    start();
    if (Date.now() - lastAt > 5000) refreshHrNavCounts(); else setValue(counts);
    return () => { listeners.delete(setValue); stop(); };
  }, []);
  return value;
}

// Calls `onChange` when someone ELSE changed something in HR (the person's own saves already reload their page).
// `areas`: only these parts of HR (the activity log's area names: 'my-day', 'attendance' ...); none = every change.
export function useHrLive(onChange, areas = null) {
  const { user } = useAuth();
  const saved = useRef(onChange);
  saved.current = onChange;
  const me = String(user?.id || user?._id || '');
  const wanted = areas ? areas.join('|') : '';
  useEffect(() => {
    let wait = null;
    const handler = (event = {}) => {
      if (event.by && event.by === me) return;
      if (wanted && !(event.areas || []).some((area) => wanted.split('|').includes(area))) return;
      window.clearTimeout(wait);
      wait = window.setTimeout(() => saved.current?.(event), 400);
    };
    const socket = getSocket();
    socket.on('hr:changed', handler);
    return () => { window.clearTimeout(wait); socket.off('hr:changed', handler); };
  }, [me, wanted]);
}
