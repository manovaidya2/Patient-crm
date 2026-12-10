import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../api/axios.js';
import { HR_PAGES } from '../nav.js';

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
  if (!data) return <div className="h-[74px] rounded-xl border border-[#E8DFCB] bg-white/60" aria-hidden="true" />;
  return (
    <nav aria-label={data.title} className="rounded-xl border border-[#E8DFCB] bg-white px-2.5 pb-2 pt-2.5 shadow-card">
      <p className="mb-1.5 ml-1 text-[10.5px] font-bold uppercase tracking-[0.12em] text-charcoal/45">{data.title}</p>
      <ol className="flex items-stretch overflow-x-auto">
        {data.steps.map((step, index) => {
          const on = step.key === current;
          return (
            <li key={step.key} className="flex min-w-[128px] flex-1 items-center">
              <Link to={HR_PAGES[step.key] || '#'} aria-current={on ? 'step' : undefined}
                className={`flex min-w-0 flex-1 items-start gap-2 rounded-lg border p-2 transition ${on ? 'border-[#D9B66F] bg-[#FBF3E2]' : 'border-transparent hover:bg-offwhite-100'}`}>
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-display text-xs font-bold ${on ? 'bg-[#D9B66F] text-teal-950' : 'bg-teal-950 text-offwhite-100'}`}>{index + 1}</span>
                <span className="min-w-0 leading-tight">
                  <span className="block text-[13px] font-bold text-charcoal">{step.label}</span>
                  <span className="block truncate text-[11.5px] text-charcoal/55">{step.sub}</span>
                  {step.warn && <span className="block truncate text-[11px] font-bold text-[#C2410C]">{step.warn}</span>}
                </span>
              </Link>
              {index < data.steps.length - 1 && <span aria-hidden="true" className="mx-0.5 h-0.5 w-2.5 shrink-0 bg-[#E8DFCB]" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
