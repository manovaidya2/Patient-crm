import { useEffect, useState } from 'react';
import api from '../api/axios.js';

// Who the signed-in person is inside Sales (GET /sales/me): their level ('owner' = Super Admin, 'staff' = Sales team),
// what they may do, and whether the Super Admin has Sales switched on. Loaded once per login.
let cache = null;
let pending = null;
if (typeof window !== 'undefined') window.addEventListener('crm:logout', () => { cache = null; pending = null; });

const load = () => {
  if (!pending) {
    pending = api.get('/sales/me', { skipCache: true })
      .then(({ data }) => { cache = { level: data.level, can: data.can || {}, system: data.system || {} }; return cache; })
      .finally(() => { pending = null; });
  }
  return pending;
};

export default function useSalesMe() {
  const [me, setMe] = useState(cache);
  const [error, setError] = useState(null); // { off, message }
  useEffect(() => {
    if (cache) { setMe(cache); return undefined; }
    let live = true;
    load().then((value) => { if (live) setMe(value); })
      .catch((err) => { if (live) setError({ off: err.response?.data?.reason === 'system_off', message: err.response?.data?.message || 'The Sales system could not be opened. Check the connection and reload.' }); });
    return () => { live = false; };
  }, []);
  return { me, error, loading: !me && !error };
}

export const errorText = (err, fallback = 'This could not be saved. Try again.') => err?.response?.data?.message || fallback;
