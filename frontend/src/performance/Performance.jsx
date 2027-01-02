// Performance (KRA & KPI): everyone's scorecard of a month or of one day, the monthly reports, and the role cards (the
// KRAs, KPIs, targets and weights). The Admin, the Manager and HR change the cards and enter the by-hand KPIs; the
// Doctor reads.
import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronRight, RefreshCw, Target } from 'lucide-react';
import api from '../api/axios.js';
import useLiveEvent from '../api/useLiveEvent.js';
import Badge from '../components/ui/Badge.jsx';
import Button from '../components/ui/Button.jsx';
import Toast from '../components/ui/Toast.jsx';
import { PageHeader, Section, StatRow, StatTile } from '../components/ui/Layout.jsx';
import { useToast } from '../components/useToast.js';
import { Tabs, alertBox, dateOf, messageOf, noteBox, whenOf } from '../daily/shared.jsx';
import { MonthPicker, NotStarted, Scorecard, ViewPicker, dayLong, dayRange, monthLabel } from './shared.jsx';
import CardSetup from './CardSetup.jsx';

const WHOLE = { day: '', from: '', to: '' }; // the whole month
// What a request sends of the view: one day, or a period, or nothing (the whole month).
const viewParams = (view) => (view.from ? { from: view.from, to: view.to } : view.day ? { day: view.day } : {});
const lastDayOf = (month) => { const [y, m] = month.split('-').map(Number); return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };

// One person's scorecard, as a page of its own.
function PersonCard({ id, month, view, setView, thisMonth, startMonth, setMonth, onBack, showToast }) {
  const [card, setCard] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { const { data } = await api.get(`/performance/person/${id}`, { params: { ...(month && !view.from ? { month } : {}), ...viewParams(view) }, skipCache: true }); setCard(data); setError(''); }
    catch (err) { setCard(null); setError(messageOf(err, 'Could not load the scorecard.')); }
  }, [id, month, view]);
  useEffect(() => { load(); }, [load]);
  useLiveEvent('performance:changed', (payload) => { if (!payload || !payload.user || payload.user === id || payload.role) load(); });
  const countAgain = async () => {
    setBusy(true);
    try { const { data } = await api.post(`/performance/person/${id}/count`, { month: card.month, ...(view.day ? { day: view.day } : {}) }); setCard(data); setView((v) => (v.from ? WHOLE : v)); showToast(data.message); }
    catch (err) { showToast(messageOf(err, 'Could not count again. Try again.'), 'error'); }
    setBusy(false);
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="outline" size="sm" onClick={onBack}><ArrowLeft size={14} />Back to the list</Button>
        <div className="flex flex-wrap items-center gap-2">
          {card?.canCount && <Button variant="ghost" size="sm" disabled={busy} onClick={countAgain}><RefreshCw size={14} />{busy ? 'Counting…' : 'Count again'}</Button>}
          {thisMonth && !view.from && <MonthPicker month={month || thisMonth} thisMonth={thisMonth} min={startMonth} onChange={(next) => { setCard(null); setError(''); setView(WHOLE); setMonth(next === thisMonth ? '' : next); }} />}
        </div>
      </div>
      {error && <p role="alert" className={alertBox}>{error}</p>}
      {!card && !error && <p className="text-[13px] text-charcoal/55">{view.from ? 'Adding up the days of the period… A month that is not counted yet is counted first, so this can take a minute.' : 'Counting from the CRM records… The first time in a month this can take a minute.'}</p>}
      {card?.notStarted && <NotStarted startDay={card.startDay} />}
      {card && !card.notStarted && (
        <>
          <div>
            <h2 className="font-display text-xl font-extrabold text-charcoal">{card.person.name}</h2>
            <p className="text-[12.5px] text-charcoal/60">{card.person.roleLabel} · {card.range ? dayRange(card.range.from, card.range.to) : card.day ? dayLong(card.day.day) : monthLabel(card.month)}</p>
          </div>
          <Scorecard card={card} onView={(next) => { if (next.from !== view.from || next.to !== view.to) setCard(null); setView(next); }} onSaved={setCard} showToast={showToast} />
        </>
      )}
    </div>
  );
}

const COLS = 'sm:grid sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_120px_150px_24px] sm:items-center';
function PersonRow({ person, part, onOpen }) {
  const has = person.kept && person.score !== null;
  return (
    <li>
      <button type="button" onClick={() => onOpen(person.id)} className={`w-full gap-x-3 rounded-lg px-2 py-2.5 text-left transition hover:bg-[#FBF7ED] ${COLS}`}>
        <span className="block text-[13.5px] font-semibold text-charcoal">{person.name}{person.toEnter > 0 && <Badge tone="orange" className="ml-2">{person.toEnter} to enter by hand</Badge>}</span>
        <span className="mt-1 flex items-center gap-2.5 sm:mt-0">
          <span className={`w-[78px] shrink-0 text-[13.5px] ${has ? 'font-bold text-charcoal' : 'font-medium text-charcoal/50'}`}>{!person.kept ? (part ? 'Not counted' : 'Counting…') : person.score === null ? 'Not scored' : `${person.score}%`}</span>
          {has && <span aria-hidden="true" className="block h-2 min-w-[40px] flex-1 rounded-r bg-[#EFE8D8]"><span className="block h-2 rounded-r bg-teal-600" style={{ width: `${Math.max(0, Math.min(100, person.score))}%`, minWidth: person.score > 0 ? 3 : 0 }} /></span>}
        </span>
        <span className="block text-[12.5px] text-charcoal/65">{person.kept ? `${person.scoredKpis} of ${person.totalKpis} KPIs` : ''}</span>
        <span className="block text-[11.5px] text-charcoal/55">{person.countedAt ? whenOf(person.countedAt) : ''}</span>
        <ChevronRight size={16} className="hidden text-charcoal/40 sm:block" />
      </button>
    </li>
  );
}

// The monthly reports: the running month so far, and every month that went to HR when it ended.
function Reports({ onOpen }) {
  const [list, setList] = useState(null);
  const [start, setStart] = useState(''); // the start day, while the counting has not started
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { const { data } = await api.get('/performance/reports', { skipCache: true }); setList(data.reports); setStart(data.notStarted ? data.startDay : ''); setError(''); }
    catch (err) { setError(messageOf(err, 'Could not load the monthly reports.')); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useLiveEvent('performance:changed', (payload) => { if (payload?.report) load(); });
  const open = (report) => {
    if (report.isNew) api.post(`/performance/reports/${report.month}/open`).catch(() => {});
    onOpen(report.month, report.running);
  };
  const cols = 'sm:grid sm:grid-cols-[minmax(0,1.2fr)_110px_130px_minmax(0,1.2fr)_24px] sm:items-center';
  return (
    <>
      {error && <p role="alert" className={alertBox}>{error}</p>}
      {!list && !error && <p className="text-[13px] text-charcoal/55">Loading the monthly reports…</p>}
      {list && start && <NotStarted startDay={start} />}
      {list && !start && (
        <>
          <p className={noteBox}>When a month ends, everyone's scorecard of it is kept as it was and the month's report comes here for HR by itself. Open a report to see each person, and inside it any single day.</p>
          <Section>
            <div className={`hidden gap-x-3 px-2 pb-1 text-[11.5px] font-semibold text-charcoal/55 ${cols}`}><span>Month</span><span>People</span><span>Average score</span><span>Report</span><span /></div>
            <ul className="divide-y divide-[#F1E9D8] border-t border-[#E8DFCB]">
              {list.map((report) => (
                <li key={report.month}>
                  <button type="button" onClick={() => open(report)} className={`w-full gap-x-3 rounded-lg px-2 py-3 text-left transition hover:bg-[#FBF7ED] ${cols}`}>
                    <span className="block text-[13.5px] font-semibold text-charcoal">{monthLabel(report.month)}{report.isNew && <Badge tone="orange" className="ml-2">New</Badge>}</span>
                    <span className="block text-[12.5px] text-charcoal/70">{report.people} {report.people === 1 ? 'person' : 'people'}</span>
                    <span className={`block text-[13.5px] ${report.average === null ? 'font-medium text-charcoal/50' : 'font-bold text-charcoal'}`}>{report.average === null ? 'Not scored' : `${report.average}%`}{report.average !== null && <span className="ml-1.5 text-[11.5px] font-medium text-charcoal/55">of {report.scored}</span>}</span>
                    <span className="block text-[12.5px] text-charcoal/65">{report.running ? 'Running month: the numbers so far' : `Final · sent to HR on ${dateOf(report.sentAt)}`}</span>
                    <ChevronRight size={16} className="hidden text-charcoal/40 sm:block" />
                  </button>
                </li>
              ))}
            </ul>
            {list.length === 1 && <p className="px-2 pt-3 text-[12.5px] text-charcoal/60">No month has ended since this system started. The first report comes when this month is over.</p>}
          </Section>
        </>
      )}
    </>
  );
}

const TABS = ['team', 'reports', 'cards'];
export default function Performance() {
  const { toasts, showToast, dismissToast } = useToast();
  const navigate = useNavigate(); const location = useLocation();
  const [params, setParams] = useSearchParams();
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'team';
  const person = params.get('person') || '';
  const [month, setMonth] = useState(''); // '' = this month
  const [view, setView] = useState(WHOLE); // one day, a period (from – to), or the whole month
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try { const { data: d } = await api.get('/performance/team', { params: { ...(month && !view.from ? { month } : {}), ...viewParams(view) }, skipCache: true }); setData(d); setError(''); }
    catch (err) { setError(messageOf(err, 'Could not load the scorecards.')); }
  }, [month, view]);
  useEffect(() => { load(); }, [load]);
  useLiveEvent('performance:changed', () => load());

  const open = (id) => setParams({ tab: 'team', person: id }, { state: { fromList: true } });
  const close = () => (location.state?.fromList ? navigate(-1) : setParams({ tab: 'team' }, { replace: true }));
  const thisMonth = data?.thisMonth || '';
  const shown = month || thisMonth;
  const pickMonth = (next) => { setData(null); setView(WHOLE); setMonth(next === thisMonth ? '' : next); };
  const openReport = (reportMonth, running) => { setData(null); setView(WHOLE); setMonth(running ? '' : reportMonth); setParams({ tab: 'team' }); };
  const pickView = (next) => { if (next.from !== view.from || next.to !== view.to) { setData(null); setError(''); } setView(next); };
  const summary = data?.summary;
  const { day } = view; const range = data?.range || null;
  const notStarted = Boolean(data?.notStarted);
  const lastDay = data && !notStarted ? (shown === data.thisMonth ? data.today : lastDayOf(shown)) : '';
  const firstDay = data && !notStarted ? (`${shown}-01` < data.startDay ? data.startDay : `${shown}-01`) : '';

  return (
    <div className="space-y-4">
      {!person && <PageHeader icon={Target} title="Performance (KRA & KPI)" subtitle="Each person's KRAs and KPIs, counted from the CRM's own records: by month, and by day."
        actions={tab === 'team' && thisMonth && !notStarted && !view.from ? <MonthPicker month={shown} thisMonth={thisMonth} min={data?.startMonth} onChange={pickMonth} /> : null} />}
      {!person && <Tabs label="Performance" value={tab} onChange={(next) => setParams({ tab: next }, { replace: true })} tabs={[['team', 'Scorecards', 0], ['reports', 'Monthly reports', 0], ['cards', 'KRA & KPI setup', 0]]} />}

      {person && <PersonCard key={person} id={person} month={month} view={view} setView={setView} thisMonth={thisMonth} startMonth={data?.startMonth} setMonth={setMonth} onBack={close} showToast={showToast} />}
      {!person && tab === 'cards' && <CardSetup showToast={showToast} />}
      {!person && tab === 'reports' && <Reports onOpen={openReport} />}

      {!person && tab === 'team' && (
        <>
          {error && <p role="alert" className={alertBox}>{error}</p>}
          {!data && !error && <p className="text-[13px] text-charcoal/55">{view.from ? 'Adding up the days of the period…' : 'Loading the scorecards…'}</p>}
          {data && notStarted && <NotStarted startDay={data.startDay} />}
          {data && !notStarted && (
            <>
              <ViewPicker view={view} min={firstDay} max={lastDay} period={data.canEdit ? { min: data.startDay, max: data.today } : null} onChange={pickView} />
              <StatRow min={150}>
                {range
                  ? <StatTile label="Period" value={dayRange(range.from, range.to)} hint="The days of these months, added up" />
                  : <StatTile label={day ? 'Day' : 'Month'} value={day ? dayLong(day).split(',').slice(1).join(',').trim() : monthLabel(data.month)} hint={day ? dayLong(day).split(',')[0] : data.month === data.thisMonth ? 'Running: the numbers so far' : 'Final: kept as the month ended'} />}
                <StatTile label="Average score" value={summary?.average === null || summary?.average === undefined ? 'Not scored' : `${summary.average}%`} hint={summary?.scored ? `of ${summary.scored} ${summary.scored === 1 ? 'person' : 'people'} with a score` : 'Nobody has a score yet'} tone={summary?.scored ? 'plain' : 'soft'} />
                <StatTile label="People" value={summary?.people ?? 0} hint="with a role card" />
              </StatRow>
              {data.counting > 0 && <p className={noteBox}>Counting {data.counting} {data.counting === 1 ? 'scorecard' : 'scorecards'} from the CRM records. This list updates by itself; you can keep working.</p>}
              {data.counting === 0 && !day && !range && summary?.scored === 0 && data.groups.length > 0 && <p className={noteBox}>Nobody has a score yet, because no targets are set. The numbers are already counted: open a person to see them, and set targets under “KRA &amp; KPI setup”.</p>}
              {data.groups.length === 0 && <p className="rounded-xl border border-[#E8DFCB] bg-white px-4 py-6 text-center text-[13px] text-charcoal/60">No one had a login in {monthLabel(data.month)}.</p>}
              {data.groups.length > 0 && (
                <Section>
                  <div className={`hidden gap-x-3 px-2 pb-1 text-[11.5px] font-semibold text-charcoal/55 ${COLS}`}><span>Name</span><span>{range ? 'Score of the period' : day ? 'Score of the day' : 'Score'}</span><span>Scored</span><span>Counted</span><span /></div>
                  {data.groups.map((group) => (
                    <div key={group.role} className="border-t border-[#E8DFCB] pb-1 pt-2.5">
                      <h3 className="px-2 text-[12px] font-bold text-sage">{group.label}</h3>
                      <ul className="divide-y divide-[#F1E9D8]">{group.people.map((p) => <PersonRow key={p.id} person={p} part={Boolean(day) || Boolean(range)} onOpen={open} />)}</ul>
                    </div>
                  ))}
                </Section>
              )}
            </>
          )}
        </>
      )}
      <Toast toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
