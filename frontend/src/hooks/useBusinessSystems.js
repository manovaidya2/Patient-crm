import { useEffect, useState } from 'react';
import api from '../api/axios.js';
import { OPERATION_SYSTEM } from '../constants/platform.js';

// The Super Admin's business systems, shared by the sidebar tabs and the settings page: one load, and every change
// made in settings shows in the tabs at once.
let cache = null;
let pending = null;
const listeners = new Set();

export const setBusinessSystems = (systems) => {
  cache = Array.isArray(systems) ? systems : null;
  listeners.forEach((listener) => listener(cache || [OPERATION_SYSTEM]));
};

const load = () => {
  if (!pending) {
    pending = api.get('/platform/systems', { skipCache: true })
      .then(({ data }) => { setBusinessSystems(data.systems); return data.systems; })
      .finally(() => { pending = null; });
  }
  return pending;
};

// A new login starts with a fresh list.
if (typeof window !== 'undefined') window.addEventListener('crm:logout', () => { cache = null; });

export default function useBusinessSystems(enabled = true) {
  const [systems, setSystems] = useState(() => cache || [OPERATION_SYSTEM]);
  const [loaded, setLoaded] = useState(Boolean(cache));
  const [error, setError] = useState('');
  useEffect(() => {
    if (!enabled) return undefined;
    const listener = (next) => { setSystems(next); setLoaded(true); };
    listeners.add(listener);
    if (cache) listener(cache);
    else load().catch((err) => setError(err.response?.data?.message || 'Business systems could not be loaded'));
    return () => { listeners.delete(listener); };
  }, [enabled]);
  const reload = () => { setError(''); return load().catch((err) => setError(err.response?.data?.message || 'Business systems could not be loaded')); };
  return { systems, loaded, error, reload };
}
