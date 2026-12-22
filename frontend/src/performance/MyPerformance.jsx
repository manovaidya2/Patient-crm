// My performance: a person's own scorecard (their KRAs and KPIs, the actual numbers, the targets, the percent and the
// graphs), for the month or for any one day of it.
import { useCallback, useEffect, useState } from 'react';
import { Target } from 'lucide-react';
import api from '../api/axios.js';
import useLiveEvent from '../api/useLiveEvent.js';
import { PageHeader } from '../components/ui/Layout.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { alertBox, messageOf } from '../daily/shared.jsx';
import { MonthPicker, NotStarted, Scorecard } from './shared.jsx';

export default function MyPerformance() {
  const { user } = useAuth();
  const [month, setMonth] = useState(''); // '' = this month
  const [day, setDay] = useState(''); // '' = the whole month
  const [thisMonth, setThisMonth] = useState('');
  const [startMonth, setStartMonth] = useState('');
  const [notStarted, setNotStarted] = useState(false);
  const [card, setCard] = useState(null);
  const [error, setError] = useState('');
  const me = String(user?.id || user?._id || '');

  const load = useCallback(async () => {
    try { const { data } = await api.get('/performance/my', { params: { ...(month ? { month } : {}), ...(day ? { day } : {}) }, skipCache: true }); setCard(data); setThisMonth(data.thisMonth); setStartMonth(data.startMonth || ''); setNotStarted(Boolean(data.notStarted)); setError(''); }
    catch (err) { setCard(null); setError(messageOf(err, 'Could not load your scorecard.')); }
  }, [month, day]);
  useEffect(() => { load(); }, [load]);
  useLiveEvent('performance:changed', (payload) => { if (!payload || !payload.user || payload.user === me || payload.role === user?.role) load(); });
  const pick = (next) => { setCard(null); setError(''); setDay(''); setMonth(next === thisMonth ? '' : next); };

  return (
    <div className="space-y-4">
      <PageHeader icon={Target} title="My performance" subtitle="Your KRAs and KPIs: what was counted, the target and the percent, for the month or for any one day."
        actions={thisMonth && !notStarted ? <MonthPicker month={month || thisMonth} thisMonth={thisMonth} min={startMonth} onChange={pick} /> : null} />
      {error && <p role="alert" className={alertBox}>{error}</p>}
      {!card && !error && <p className="text-[13px] text-charcoal/55">Counting your work from the CRM records… The first time in a month this can take a minute.</p>}
      {card?.notStarted && <NotStarted startDay={card.startDay} />}
      {card && !card.notStarted && <Scorecard card={card} onView={(next) => setDay(next.day)} />}
    </div>
  );
}
