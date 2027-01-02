import { useEffect, useState } from 'react';
import api from '../api/axios.js';

// Everyone HR keeps (GET /hr/employees), shared by every picker: loaded once, refreshed after a save anywhere.
let cache = null;
let pending = null;
if (typeof window !== 'undefined') {
  window.addEventListener('crm:logout', () => { cache = null; });
  window.addEventListener('crm:data-changed', () => { cache = null; });
}
const load = () => {
  if (!pending) pending = api.get('/hr/employees', { skipCache: true }).then(({ data }) => { cache = data; return data; }).finally(() => { pending = null; });
  return pending;
};

// { people (working: not exited, not set aside), everyone, departments, loaded }
export default function usePeople() {
  const [data, setData] = useState(cache);
  useEffect(() => {
    let live = true;
    if (!cache) load().then((value) => { if (live) setData(value); }).catch(() => { if (live) setData({ people: [], departments: [] }); });
    return () => { live = false; };
  }, []);
  const everyone = data?.people || [];
  return { people: everyone.filter((p) => !p.excluded && p.status !== 'exited'), everyone, departments: data?.departments || [], systems: data?.systems || [], loaded: Boolean(data) };
}

// A select of the working people. value / onChange carry the person id (the id the Employees list gives).
export const personLabel = (person) => [person.name, person.designation || person.department].filter(Boolean).join(' · ');
