import { useEffect, useState } from 'react';
import api from '../api/axios.js';

// Who the signed-in person is inside HR (GET /hr/me): their level ('owner' = Super Admin, 'admin' = HR Admin,
// 'staff' = HR), what they may do, and whether the Super Admin has HR switched on. Loaded once per login.
let cache = null;
let pending = null;
if (typeof window !== 'undefined') window.addEventListener('crm:logout', () => { cache = null; pending = null; });

const load = () => {
  if (!pending) {
    pending = api.get('/hr/me', { skipCache: true })
      .then(({ data }) => { cache = { level: data.level, can: data.can || {}, system: data.system || {} }; return cache; })
      .finally(() => { pending = null; });
  }
  return pending;
};

export default function useHrMe() {
  const [me, setMe] = useState(cache);
  const [error, setError] = useState(null); // { off, message }
  useEffect(() => {
    if (cache) { setMe(cache); return undefined; }
    let live = true;
    load().then((value) => { if (live) setMe(value); })
      .catch((err) => { if (live) setError({ off: err.response?.data?.reason === 'system_off', message: err.response?.data?.message || 'The HR system could not be opened. Check the connection and reload.' }); });
    return () => { live = false; };
  }, []);
  return { me, error, loading: !me && !error };
}

export const errorText = (err, fallback = 'This could not be saved. Try again.') => err?.response?.data?.message || fallback;
