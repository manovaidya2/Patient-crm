import { hrNavHint, useHrNavCounts } from '../useHrLive.js';

// The orange count beside an HR menu item: what waits for this login on that page (approvals for the HR Admin,
// assigned tasks and requests for the HR login). Live: it moves as soon as something changes, with no page refresh.
export default function NavBadge({ to, collapsed }) {
  const count = useHrNavCounts()[to] || 0;
  if (!count) return null;
  const hint = hrNavHint(to) || 'Waiting for you';
  if (collapsed) return <span className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-orange-500" aria-label={`${count}: ${hint}`} title={hint} />;
  return <span className="rounded-full bg-orange-500 px-2 py-0.5 text-[10px] font-bold text-white" title={hint} aria-label={`${count}: ${hint}`}>{count > 99 ? '99+' : count}</span>;
}
