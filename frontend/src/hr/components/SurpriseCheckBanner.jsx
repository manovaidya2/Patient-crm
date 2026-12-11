import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BellRing } from 'lucide-react';
import api from '../../api/axios.js';
import { HR_PAGES } from '../nav.js';

// A surprise doctor check is open (Floor Rounds & Checks): a red bar on every HR page until it is answered or its
// time runs out. Checked every 2 minutes (the database link is slow) and on each page change.
export default function SurpriseCheckBanner() {
  const { pathname } = useLocation();
  const [ping, setPing] = useState(null);
  useEffect(() => {
    let live = true;
    const check = () => api.get('/hr/ops/rounds/today', { skipCache: true })
      .then(({ data }) => { if (live) setPing(data.activePing && data.can?.answer ? data.activePing : null); })
      .catch(() => { if (live) setPing(null); });
    check();
    const timer = window.setInterval(check, 2 * 60 * 1000);
    return () => { live = false; window.clearInterval(timer); };
  }, [pathname]);
  if (!ping) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 bg-[#B42318] px-4 py-2.5 text-sm text-white sm:px-8">
      <BellRing size={16} aria-hidden="true" className="shrink-0 animate-pulse" />
      <span className="min-w-0 flex-1 font-semibold">Surprise doctor check: answer within {ping.minutesLeft} min (closes {ping.closesAt}). Be on the floor and reply from where you are standing.</span>
      <Link to={`${HR_PAGES.rounds}?answer=1`} className="shrink-0 rounded-md bg-white px-3 py-1 text-xs font-bold text-[#B42318] hover:bg-offwhite-100">Answer now</Link>
    </div>
  );
}
