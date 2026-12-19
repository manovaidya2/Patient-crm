import useTaskCounts from '../../hooks/useTaskCounts.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { isSalesLogin } from '../constants.js';

// The orange count beside a Sales menu item: the same pending counts the Operation menu showed a Sales login
// ("My work today" carries the total, every other page its own).
export default function NavBadge({ to, collapsed }) {
  const { user } = useAuth();
  const team = isSalesLogin(user);
  const counts = useTaskCounts('sales-menu', team);
  if (!team) return null;
  const count = to === '/admin/daily-work' ? Object.values(counts).reduce((sum, n) => sum + Number(n || 0), 0) : Number(counts[to] || 0);
  if (!count) return null;
  if (collapsed) return <span className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-orange-500" aria-label={`${count} waiting for you`} title="Waiting for you" />;
  return <span className="rounded-full bg-orange-500 px-2 py-0.5 text-[10px] font-bold text-white" title="Waiting for you" aria-label={`${count} waiting for you`}>{count > 99 ? '99+' : count}</span>;
}
