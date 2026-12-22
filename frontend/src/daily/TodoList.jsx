// To do (staff): today's work first, then apart from it what is left from earlier days. Work
// planned for a later day shows when its day comes.
// The same open work as the orange counts of the menu; an item leaves by itself once the work is saved in the CRM.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import api from '../api/axios.js';
import useStaleState from '../hooks/useStaleState.js';
import { Section } from '../components/ui/Layout.jsx';
import MedicineCategoriesCard from '../components/MedicineCategoriesCard.jsx';
import PaymentDueCategoriesCard from '../components/PaymentDueCategoriesCard.jsx';
import { ROLES } from '../constants/roles.js';
import { Chip, More, alertBox, messageOf, openWhen, pageName } from './shared.jsx';

const PILL = { today: 'bg-[#FFF1E6] text-[#C2410C]', before: 'bg-[#FDE2E1] text-[#9F1D1D]', nodate: 'bg-[#F3EEE2] text-charcoal/70' };

function Items({ items, showPage }) {
  return (
    <ul className="divide-y divide-[#F0E8D8] rounded-xl border border-[#F0E8D8]">
      {items.map((i) => (
        <li key={`${i.page}-${i.key}`}>
          <Link to={i.href} className="flex items-center gap-3 px-3 py-2.5 hover:bg-[#FBF7ED]">
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="break-words text-[13.5px] font-bold text-charcoal">{i.title}</span><span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${PILL[i.group]}`}>{openWhen(i)}</span></span>
              <span className="mt-0.5 block break-words text-[12px] text-charcoal/65">{[showPage ? pageName(i) : '', i.detail].filter(Boolean).join(' · ')}</span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-cardline bg-white px-2.5 py-1.5 text-xs font-bold text-charcoal">Open <ArrowRight size={13} /></span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function TodoList({ role, onCounts }) {
  const [data, setData] = useStaleState('daily-todo', null);
  const [error, setError] = useState('');
  const [pick, setPick] = useState('');
  const load = useCallback(async () => {
    try { const { data: d } = await api.get('/daily/my/todo', { skipCache: true }); setData(d); setError(''); }
    catch (err) { setError(messageOf(err, 'Could not load your work.')); }
  }, [setData]);
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);
  useEffect(() => { if (data) onCounts?.({ total: data.total, today: data.today, before: data.before }); }, [data, onCounts]);

  if (!data) return error ? <p role="alert" className={alertBox}>{error}</p> : <p className="text-[13px] text-charcoal/55">Loading your work…</p>;
  const kinds = [...data.list.reduce((m, i) => m.set(pageName(i), (m.get(pageName(i)) || 0) + 1), new Map())];
  const picked = kinds.some(([name]) => name === pick) ? pick : '';
  const of = (group) => data.list.filter((i) => i.group === group && (!picked || pageName(i) === picked));
  const today = of('today'); const before = of('before'); const nodate = of('nodate');
  const showPage = kinds.length > 1 && !picked;
  return (
    <div className="space-y-4">
      {error && <p role="alert" className={alertBox}>{error}</p>}
      {kinds.length > 1 && (
        <div className="flex flex-wrap gap-1.5" aria-label="Kinds of work">
          <Chip on={!picked} onClick={() => setPick('')}>All {data.list.length}</Chip>
          {kinds.map(([name, n]) => <Chip key={name} on={picked === name} onClick={() => setPick(picked === name ? '' : name)}>{name} {n}</Chip>)}
        </div>
      )}
      <Section title={`Today’s work · ${today.length}`} tone={today.length ? 'action' : undefined}>
        {today.length ? <More items={today} first={25}>{(items) => <Items items={items} showPage={showPage} />}</More>
          : <p className="flex items-center gap-2 text-[13px] text-charcoal/70"><CheckCircle2 size={18} className="shrink-0 text-[#2F8F5B]" />{before.length ? 'Nothing is left of today’s work. You can finish the work from before.' : 'Nothing is waiting for today. New work shows here by itself.'}</p>}
      </Section>
      {before.length > 0 && (
        <Section title={`Pending from before · ${before.length}`}>
          <p className="-mt-2 mb-2.5 text-[12.5px] text-charcoal/65">Work of earlier days that is not finished, the oldest first.</p>
          <More items={before} first={10}>{(items) => <Items items={items} showPage={showPage} />}</More>
        </Section>
      )}
      {nodate.length > 0 && <Section title={`No date set · ${nodate.length}`}><More items={nodate} first={5}>{(items) => <Items items={items} showPage={showPage} />}</More></Section>}
      {data.unlisted > 0 && <p className="text-[12.5px] text-charcoal/60">{data.unlisted} more are open on their pages.</p>}
      {data.unread?.length > 0 && <p className="text-[12.5px] font-semibold text-[#C2410C]">Could not be read just now, so not counted: {data.unread.map((page) => pageName({ page })).join(', ')}.</p>}
      {data.chats > 0 && <Link to="/admin/team-chat" className="block text-[13px] font-semibold text-sage hover:underline">{data.chats} unread in Team Chat</Link>}
      {[ROLES.IN_TRANSIT, ROLES.MEDICINE_DEPARTMENT].includes(role) && <><MedicineCategoriesCard /><PaymentDueCategoriesCard /></>}
    </div>
  );
}
