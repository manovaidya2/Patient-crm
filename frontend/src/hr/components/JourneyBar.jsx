import { useEffect, useState } from 'react';
import api from '../../api/axios.js';
import { HR_PAGES } from '../nav.js';
import StepTrack from './StepTrack.jsx';

// The journey bar on top of the HR pages (as in the sample): every step of hiring, or of an employee's life, with
// its live count and what is waiting. kind: 'hire' | 'people'. current: the step key of this page.
let cache = {};
if (typeof window !== 'undefined') {
  window.addEventListener('crm:logout', () => { cache = {}; });
  window.addEventListener('crm:data-changed', () => { cache = {}; });
}

export default function JourneyBar({ kind = 'hire', current }) {
  const [data, setData] = useState(cache[kind] || null);
  useEffect(() => {
    let live = true;
    api.get(`/hr/journey/${kind}`, { skipCache: true })
      .then(({ data: body }) => { cache[kind] = body; if (live) setData(body); })
      .catch(() => { /* the bar is a guide; the page works without it */ });
    return () => { live = false; };
  }, [kind]);
  if (!data) return <div className="h-[112px] animate-pulse rounded-[14px] border border-[#E8DFCB] bg-white/70" aria-hidden="true" />;
  const steps = data.steps.map((step) => ({ ...step, to: HR_PAGES[step.key] || '', state: step.key === current ? 'now' : '' }));
  return <StepTrack title={data.title} steps={steps} />;
}
