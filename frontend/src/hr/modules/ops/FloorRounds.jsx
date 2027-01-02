import { useState } from 'react';
import { AlertTriangle, Footprints, Play } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import { errorText } from '../../useHr.js';
import { Empty, Loading, Notice, PageHeader, Panel, Tabs, TodayTile } from '../../components/HrUi.jsx';
import { clock12, useLoad, useTab } from './opsUi.jsx';
import RoundForm from './RoundForm.jsx';
import { IssuesTab, RULES, SLOT_STYLE } from './RoundTabs.jsx';

const MATCH = { yes: 'matched', partly: 'partly', no: 'did not match' };

// Floor Rounds: a round of the clinic every 30 minutes, and issues rechecked in person.
export default function FloorRounds() {
  const [tab, setTab] = useTab('today');
  const { data: t, error, reload } = useLoad('/hr/ops/rounds/today');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [startError, setStartError] = useState('');
  if (error && !t) return <Notice tone="error">{error}</Notice>;
  if (!t) return <Loading>Loading floor rounds...</Loading>;
  const start = async () => {
    setBusy(true); setStartError('');
    try { await api.post('/hr/ops/rounds/start'); setNotice(''); await reload(); } catch (err) { setStartError(errorText(err)); } finally { setBusy(false); }
  };
  const r = t.rounds;

  return (
    <div className="space-y-5">
      <PageHeader title="Floor Rounds" icon={Footprints}>A round of the whole clinic every 30 minutes, and every problem rechecked in person.</PageHeader>

      {notice && <Notice tone="good">{notice}</Notice>}

      <Tabs value={tab} onChange={setTab} tabs={[
        { key: 'today', label: 'Today' },
        { key: 'issues', label: 'Issues and rechecks', count: t.openIssues, alert: t.openIssuesEarlier > 0 },
        { key: 'rules', label: 'Rules and escalation' },
      ]} />

      {tab === 'today' && (
        <div className="space-y-5">
          {!t.working && <Notice>Today is the office's day off or a holiday: no rounds are due.</Notice>}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <TodayTile label="Rounds done today" value={r ? `${r.done}/${r.total}` : '—'} sub={r ? (r.missed ? `Missed ${r.missed}` : 'None missed') : 'Office closed'} tone={r ? (r.missed ? 'bad' : 'good') : ''} />
            <TodayTile label="This week" value={t.weekPercent === null ? '—' : `${t.weekPercent}%`} sub="Rounds completed (target 90%)" tone={t.weekPercent === null ? '' : t.weekPercent >= 90 ? 'good' : 'warn'} />
            <TodayTile label="Open issues" value={t.openIssues} sub={`${t.openIssuesEarlier} from earlier days`} tone={t.openIssuesEarlier ? 'warn' : ''} onClick={() => setTab('issues')} />
          </div>

          {t.openRound ? (
            <RoundForm round={t.openRound} areas={t.areas} askNext={t.askNext} defaultQuestion={t.defaultQuestion} onDone={(message) => { setNotice(message); reload(); }} />
          ) : r && (
            <Panel title={r.due ? `A round is due now: ${clock12(r.due.time)}` : r.next ? `Next round: ${clock12(r.next.time)}` : 'No more rounds today'}
              hint="Rounds run every 30 minutes through the day. In a busy OPD, check the key areas every 15 minutes. A round counts if it is saved from 10 minutes before to 20 minutes after the slot."
              action={t.can.round && <Button variant={r.due ? 'orange' : 'primary'} onClick={start} disabled={busy}><Play size={14} />Start round now</Button>}>
              <ul className="flex flex-wrap gap-1.5" aria-label="Today's round slots">
                {r.slots.map((s) => <li key={s.slot} className={`rounded-md border px-2 py-1 text-[11.5px] font-bold tabular-nums ${SLOT_STYLE[s.state]}`} title={s.state}>{s.state === 'done' && '✓ '}{s.time}{s.state === 'missed' && ' missed'}</li>)}
              </ul>
              {startError && <div className="mt-3"><Notice tone="error">{startError}</Notice></div>}
            </Panel>
          )}

          <Panel title="Today's rounds" hint="Newest first.">
            {!t.roundsToday.length && <Empty>No round logged yet today.</Empty>}
            <ul className="divide-y divide-[#F0E8D8]">
              {t.roundsToday.map((round) => (
                <li key={round.id} className="py-2.5 text-[13px]">
                  <span className="font-semibold text-charcoal">{clock12(round.time)} · {round.minutes} min · {round.issues ? <span className="text-[#C2410C]">{round.issues} issue{round.issues === 1 ? '' : 's'}</span> : 'all OK'}</span>
                  <span className="block text-charcoal/60">Asked: {round.checks.map((c) => `${c.personName} (${MATCH[c.match]})`).join(', ')} · by {round.byName}</span>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      )}
      {tab === 'issues' && <IssuesTab canRecheck={t.can.recheck} />}
      {tab === 'rules' && (
        <div className="grid gap-3 md:grid-cols-2">
          {RULES.map(([title, text]) => (
            <div key={title} className="rounded-[14px] border border-[#E8DFCB] bg-white p-4 shadow-card">
              <p className="flex items-center gap-2 font-display text-[14px] font-bold text-charcoal"><AlertTriangle size={14} aria-hidden="true" className="text-[#B7791F]" />{title}</p>
              <p className="mt-1.5 text-[13px] leading-relaxed text-charcoal/70">{text}</p>
            </div>
          ))}
        </div>
      )}

    </div>
  );
}
