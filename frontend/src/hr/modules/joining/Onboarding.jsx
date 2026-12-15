import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, Pencil, Play, UserCheck } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { formatDay, todayDay } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import JourneyBar from '../../components/JourneyBar.jsx';
import { Avatar, DataTable, Empty, Field, Loading, Notice, PageHeader, Panel, Progress, Tabs, inputClass } from '../../components/HrUi.jsx';
import { Rating, ScorePill, useAction, useLoad, useTab } from './joiningUi.jsx';
import LinesEditor from './LinesEditor.jsx';
import ProbationReport from './ProbationReport.jsx';

const TABS = ['trp', 'plan', 'checklist', 'probation'];
const DECISION_TONE = { Select: 'green', Extend: 'amber', 'Not selected': 'danger' };
const personLink = (person) => `${HR_PAGES.employees}/${person.id}`;

// ---------- TRP scoring ----------

function TrpCard({ record, criteria, can, onChanged }) {
  const [ratings, setRatings] = useState(record.ratings);
  const [score, setScore] = useState(record.score);
  const [decide, setDecide] = useState(null); // { decision, note, switchOffLogin }
  const { busy, error, setError, run } = useAction();
  useEffect(() => { setRatings(record.ratings); setScore(record.score); }, [record]);
  const p = record.person;

  const rate = async (key, value) => {
    const before = ratings;
    setRatings({ ...ratings, [key]: value });
    const data = await run(() => api.put(`/hr/joining/trp/${record.id}/ratings`, { ratings: { [key]: value } }));
    if (data?.record) { setRatings(data.record.ratings); setScore(data.record.score); } else setRatings(before);
  };
  const open = (decision) => { setError(''); setDecide({ decision, note: '', switchOffLogin: false }); };
  const submit = async (event) => {
    event.preventDefault();
    const data = await run(() => api.post(`/hr/joining/trp/${record.id}/decision`, decide));
    if (data) { setDecide(null); onChanged(data.message); }
  };

  return (
    <section className="rounded-[14px] border border-[#E8DFCB] bg-white shadow-card">
      <div className="flex flex-wrap items-center gap-3 border-b border-[#F0E8D8] px-4 py-3.5 sm:px-5">
        <Avatar name={p.name} />
        <div className="min-w-0 flex-1">
          <Link to={personLink(p)} className="font-display text-[15px] font-bold text-charcoal hover:text-teal-800">{p.name}</Link>
          <p className="text-xs text-charcoal/55">{p.roleFamilyName} · TRP {formatDay(record.start)}{record.ends && record.ends !== record.start ? ` to ${formatDay(record.ends)}` : ''}</p>
        </div>
        {record.decision ? <Badge tone={DECISION_TONE[record.decision]}>{record.decision}</Badge> : <Badge tone="orange">Decision pending</Badge>}
      </div>
      <div className="p-4 sm:p-5">
        <ul className="divide-y divide-[#F0E8D8]">
          {criteria.map((c) => (
            <li key={c.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
              <span className="min-w-0 flex-1 text-[13px] text-charcoal">
                {c.name} {c.critical && <Badge tone="danger" className="ml-1">Critical</Badge>}
                <span className="ml-2 text-xs text-charcoal/45">weight {c.weight}</span>
              </span>
              <Rating label={c.name} value={ratings[c.key]} disabled={record.locked || busy} onChange={(v) => rate(c.key, v)} />
            </li>
          ))}
        </ul>
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-offwhite-100 px-3.5 py-3">
          <ScorePill value={score.pct} />
          {score.suggestion && <Badge tone={DECISION_TONE[score.suggestion]}>Suggestion: {score.suggestion}</Badge>}
          <span className="min-w-0 flex-1 text-[13px] text-charcoal/65">{score.reason}</span>
        </div>
        {record.decision && (
          <p className="mt-3 text-[13px] text-charcoal/70">Decided {formatDay(record.decidedOn)} by {record.decidedByName}{record.pctAtDecision !== null && record.pctAtDecision !== undefined ? ` at ${record.pctAtDecision}%` : ''}{record.decisionNote ? `: ${record.decisionNote}` : ''}</p>
        )}
        {error && !decide && <div className="mt-3"><Notice tone="error">{error}</Notice></div>}
        {!record.locked && (
          <div className="mt-4 flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => open('Select')}>Select</Button>
            <Button variant="outline" disabled={busy} onClick={() => open('Extend')}>Extend</Button>
            <Button variant="danger" disabled={busy} onClick={() => open('Not selected')}>Not selected</Button>
            <Link to={HR_PAGES.letters}><Button variant="ghost">Message templates</Button></Link>
          </div>
        )}
      </div>

      <Modal open={Boolean(decide)} onClose={() => !busy && setDecide(null)} title={decide ? `${decide.decision}: ${p.name}` : ''}>
        {decide && (
          <form onSubmit={submit} className="space-y-4">
            <p className="text-sm leading-relaxed text-charcoal/75">
              {decide.decision === 'Select' && 'The person stays on probation. Finish the onboarding checklist and send the appointment letter.'}
              {decide.decision === 'Extend' && 'The TRP stays open: rate again after the extra days, then decide.'}
              {decide.decision === 'Not selected' && `${p.name} is marked Exited today. Send the outcome message.`}
            </p>
            {score.suggestion && score.suggestion !== decide.decision && <Notice tone="warn">The scorecard suggests {score.suggestion} ({score.reason}).</Notice>}
            <Field label={decide.decision === 'Not selected' ? 'Why (the grounds)' : 'Note'} required={decide.decision === 'Not selected'}>
              <textarea className={`${inputClass} min-h-[72px]`} required={decide.decision === 'Not selected'} maxLength={1000} value={decide.note} onChange={(e) => setDecide({ ...decide, note: e.target.value })} />
            </Field>
            {decide.decision === 'Not selected' && p.hasLogin && p.loginActive && (can.switchOffLogin
              ? <label className="flex items-start gap-2 text-sm text-charcoal"><input type="checkbox" className="mt-1" checked={decide.switchOffLogin} onChange={(e) => setDecide({ ...decide, switchOffLogin: e.target.checked })} />Also switch off {p.name}'s login now (they are signed out everywhere)</label>
              : <Notice>{p.name} has a login. The HR Admin or the Super Admin can switch it off.</Notice>)}
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => setDecide(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" variant={decide.decision === 'Not selected' ? 'danger' : 'primary'} disabled={busy}>{busy ? 'Saving...' : `Confirm: ${decide.decision}`}</Button>
            </div>
          </form>
        )}
      </Modal>
    </section>
  );
}

function TrpTab({ data, reload, setNotice }) {
  const [start, setStart] = useState(null);
  const { busy, error, setError, run } = useAction();
  const pending = data.records.filter((r) => !r.locked);
  const done = data.records.filter((r) => r.locked);
  const save = async (event) => {
    event.preventDefault();
    if (await run(() => api.post('/hr/joining/trp', { personId: start.personId, start: start.start }))) { setStart(null); setNotice('TRP started.'); reload(); }
  };
  return (
    <div className="space-y-4">
      <Notice>Every new joiner goes through a {data.thresholds.trpDays}-day Training and Review Period. Select needs {data.thresholds.trpSelect}% or more with no critical criterion rated 1 or 2; Extend from {data.thresholds.trpExtend}%. The suggestion is a guide: you decide.</Notice>
      {data.startable.length > 0 && (
        <Panel title="On probation without a TRP" hint="People who joined before this system or were added by hand. Start a TRP only if they are still in their first days.">
          <ul className="flex flex-wrap gap-2">
            {data.startable.map((p) => <li key={p.id}><Button size="sm" variant="outline" onClick={() => { setError(''); setStart({ personId: p.id, name: p.name, start: p.joiningDate || todayDay() }); }}><Play size={13} />{p.name}</Button></li>)}
          </ul>
        </Panel>
      )}
      {pending.length === 0 && <Empty>No TRP is waiting for a decision. New hires show here as soon as their offer is turned into an employee.</Empty>}
      <div className="grid gap-4 xl:grid-cols-2">
        {pending.map((record) => <TrpCard key={record.id} record={record} criteria={data.criteria} can={data.can} onChanged={(message) => { setNotice(message); reload(); }} />)}
      </div>
      {done.length > 0 && (
        <Panel title="Decided" hint="The last decisions, newest first.">
          <DataTable rows={done.slice(0, 30)} columns={[
            { key: 'name', label: 'Person', render: (r) => <Link to={personLink(r.person)} className="font-semibold hover:text-teal-800">{r.person.name}</Link> },
            { key: 'start', label: 'TRP', render: (r) => formatDay(r.start) },
            { key: 'score', label: 'Score', render: (r) => <ScorePill value={r.pctAtDecision ?? r.score.pct} /> },
            { key: 'decision', label: 'Decision', render: (r) => <Badge tone={DECISION_TONE[r.decision]}>{r.decision}</Badge> },
            { key: 'by', label: 'Decided', render: (r) => `${formatDay(r.decidedOn)} · ${r.decidedByName}` },
          ]} />
        </Panel>
      )}
      <Modal open={Boolean(start)} onClose={() => !busy && setStart(null)} title={start ? `Start TRP: ${start.name}` : ''}>
        {start && (
          <form className="space-y-4" onSubmit={save}>
            <Field label="First day of the TRP" required><input className={inputClass} type="date" required value={start.start} onChange={(e) => setStart({ ...start, start: e.target.value })} /></Field>
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4"><Button variant="outline" onClick={() => setStart(null)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Start TRP'}</Button></div>
          </form>
        )}
      </Modal>
    </div>
  );
}

// ---------- TRP plan and criteria ----------

function PlanTab({ data, reload, setNotice }) {
  const [family, setFamily] = useState('counsellor');
  const [editing, setEditing] = useState(''); // 'trpCrit' | 'trpNot'
  const { busy, error, setError, run } = useAction();
  const save = async (part, list) => { if (await run(() => api.put(`/hr/joining/library/${part}`, { list }))) { setEditing(''); setNotice('List saved.'); reload(); } };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Day 1 schedule (all roles)">
        <ol className="space-y-2">
          {data.trpDay1.map(([time, what]) => <li key={time} className="flex gap-3 text-[13px]"><span className="w-12 shrink-0 font-bold tabular-nums text-teal-800">{time}</span><span className="text-charcoal">{what}</span></li>)}
        </ol>
      </Panel>
      <Panel title="Role module and Day 2" action={<select aria-label="Role family" className={`${inputClass} w-48 sm:w-56`} value={family} onChange={(e) => setFamily(e.target.value)}>{data.families.map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}</select>}>
        <ol className="list-decimal space-y-1.5 pl-5 text-[13px] text-charcoal">{(data.trpRole[family] || data.trpRole.other).map((step) => <li key={step}>{step}</li>)}</ol>
      </Panel>
      <Panel title="Selection criteria" hint="Rated 1 to 5. A critical criterion rated 1 or 2 means Not selected." action={data.can.editLibrary && <Button size="sm" variant="outline" onClick={() => { setError(''); setEditing('trpCrit'); }}><Pencil size={13} />Edit</Button>}>
        <ul className="divide-y divide-[#F0E8D8] text-[13px]">
          {data.criteria.map((c) => <li key={c.key} className="flex items-center gap-2 py-2"><span className="flex-1">{c.name}</span>{c.critical && <Badge tone="danger">Critical</Badge>}<span className="w-16 text-right text-charcoal/55">weight {c.weight}</span></li>)}
        </ul>
      </Panel>
      <Panel title="When the person is not selected" action={data.can.editLibrary && <Button size="sm" variant="outline" onClick={() => { setError(''); setEditing('trpNot'); }}><Pencil size={13} />Edit</Button>}>
        <ul className="list-disc space-y-1.5 pl-5 text-[13px] text-charcoal">{data.trpNot.map((line) => <li key={line}>{line}</li>)}</ul>
      </Panel>
      <LinesEditor open={editing === 'trpCrit'} title="TRP criteria" hint="Name, weight (0.5 to 10) and whether a low rating fails the TRP." rows={data.criteria}
        columns={[{ key: 'name', label: 'Criterion' }, { key: 'weight', label: 'Weight', type: 'number', width: 'w-24' }, { key: 'critical', label: 'Critical', type: 'check', width: 'w-24' }]}
        blank={{ name: '', weight: 1, critical: false }} busy={busy} error={error} onClose={() => setEditing('')} onSave={(rows) => save('trpCrit', rows)} />
      <LinesEditor open={editing === 'trpNot'} title="Not-selected conditions" rows={data.trpNot} columns={null} busy={busy} error={error} onClose={() => setEditing('')} onSave={(rows) => save('trpNot', rows)} />
    </div>
  );
}

// ---------- Onboarding checklist ----------

function ChecklistTab({ personParam, setNotice }) {
  const { data, error, reload } = useLoad('/hr/joining/onboarding');
  const [chosen, setChosen] = useState('');
  const [editing, setEditing] = useState(false);
  const [done, setDone] = useState({});
  const action = useAction();
  useEffect(() => {
    if (!data) return;
    const wanted = data.joiners.find((j) => j.id === personParam || j.profileId === personParam);
    setChosen((current) => (wanted ? wanted.id : current && data.joiners.some((j) => j.id === current) ? current : data.joiners[0]?.id || ''));
  }, [data, personParam]);
  const joiner = data?.joiners.find((j) => j.id === chosen);
  useEffect(() => { setDone(Object.fromEntries((joiner?.done || []).map((d) => [d.key, d]))); }, [joiner]);
  const phases = useMemo(() => {
    const map = new Map();
    (data?.items || []).forEach((i) => map.set(i.phase, [...(map.get(i.phase) || []), i]));
    return [...map.entries()];
  }, [data]);
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading />;
  const count = data.items.filter((i) => done[i.key]).length;

  const tick = async (item, value) => {
    setDone((prev) => { const next = { ...prev }; if (value) next[item.key] = { key: item.key }; else delete next[item.key]; return next; });
    const result = await action.run(() => api.post(`/hr/joining/onboarding/${joiner.id}/items/${item.key}`, { done: value }));
    if (result?.done) setDone(Object.fromEntries(result.done.map((d) => [d.key, d]))); else reload();
  };
  const saveList = async (rows) => { if (await action.run(() => api.put('/hr/joining/library/onbItems', { list: rows }))) { setEditing(false); setNotice('Checklist saved.'); reload(); } };
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold text-charcoal">Joiner
          <select className={`${inputClass} max-w-sm`} value={chosen} onChange={(e) => setChosen(e.target.value)}>
            {!data.joiners.length && <option value="">No joiners</option>}
            {data.joiners.map((j) => <option key={j.id} value={j.id}>{j.name} · {j.progress.done}/{j.progress.total}</option>)}
          </select>
        </label>
        {data.can.editLibrary && <Button variant="outline" onClick={() => { action.setError(''); setEditing(true); }}><Pencil size={14} />Edit checklist</Button>}
      </div>
      {!joiner ? <Empty>No one is joining or on probation. Joiners show here from the day their offer becomes an employee.</Empty> : (
        <Panel title={joiner.name} hint={`${joiner.designation || joiner.roleFamilyName}${joiner.joiningDate ? ` · joined ${formatDay(joiner.joiningDate)}` : ''}`} action={<span className="text-sm font-bold text-charcoal">{count} of {data.items.length} done</span>}>
          <Progress percent={data.items.length ? Math.round((count / data.items.length) * 100) : 0} />
          {action.error && !editing && <div className="mt-3"><Notice tone="error">{action.error}</Notice></div>}
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {phases.map(([phase, items]) => (
              <div key={phase}>
                <p className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-sage">{phase}</p>
                <ul className="space-y-1">
                  {items.map((item) => (
                    <li key={item.key}>
                      <label className={`flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 text-[13px] hover:bg-offwhite-100 ${done[item.key] ? 'text-charcoal/55' : 'text-charcoal'}`}>
                        <input type="checkbox" className="mt-0.5" checked={Boolean(done[item.key])} onChange={(e) => tick(item, e.target.checked)} />
                        <span className={`min-w-0 flex-1 ${done[item.key] ? 'line-through decoration-charcoal/30' : ''}`}>{item.task}</span>
                        <Badge tone={item.owner === 'hr' ? 'teal' : 'purple'}>{item.owner === 'hr' ? 'HR' : 'Manager'}</Badge>
                      </label>
                      {done[item.key]?.byName && <p className="ml-8 text-[11px] text-charcoal/45">{done[item.key].byName}{done[item.key].at ? ` · ${formatDay(String(done[item.key].at).slice(0, 10))}` : ''}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Panel>
      )}
      <LinesEditor open={editing} title="Onboarding checklist" hint="Phase, task and who does it." rows={data.items}
        columns={[{ key: 'phase', label: 'Phase', width: 'w-36' }, { key: 'task', label: 'Task' }, { key: 'owner', label: 'Owner', type: 'select', options: [['hr', 'HR'], ['mgr', 'Manager']], width: 'w-32' }]}
        blank={{ phase: 'Day 1', task: '', owner: 'hr' }} busy={action.busy} error={action.error} onClose={() => setEditing(false)} onSave={saveList} />
    </div>
  );
}

// ---------- Probation reviews ----------

const TITLES = { review: 'Probation review', confirm: 'Confirm probation', extend: 'Extend probation', exit: 'Probation not confirmed' };

function ProbationTab({ setNotice }) {
  const { data, error, reload } = useLoad('/hr/joining/probation');
  const [dialog, setDialog] = useState(null); // { kind, row, ... }
  const [report, setReport] = useState(null); // the row whose probation report is open
  const { busy, error: saveError, setError, run } = useAction();
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading />;
  const open = (kind, row, extra = {}) => { setError(''); setDialog({ kind, row, ...extra }); };
  const submit = async (event) => {
    event.preventDefault();
    const { kind, row } = dialog;
    const body = kind === 'review' ? { day: dialog.day, rating: dialog.rating, note: dialog.note, recommendation: dialog.recommendation }
      : kind === 'confirm' ? { date: dialog.date } : kind === 'extend' ? { days: dialog.days } : { note: dialog.note };
    const result = await run(() => api.post(`/hr/joining/probation/${row.id}/${kind === 'review' ? 'reviews' : kind}`, body));
    if (result) { setDialog(null); setNotice(result.message); reload(); }
  };
  const checkpoints = (row) => (row.info.checkpoints.length ? row.info.checkpoints : [{ day: 30 }, { day: 60 }, { day: data.probationDays }]);
  return (
    <div className="space-y-4">
      <Notice>Reviews at day 30, 60 and {data.probationDays}. Confirm needs a score of 70% or more, good attendance and no open warnings. Confirming and exiting are for the HR Admin or the Super Admin.</Notice>
      <DataTable rows={data.rows} empty="No one is on probation." columns={[
        { key: 'name', label: 'Employee', render: (r) => <><Link to={personLink(r)} className="font-semibold hover:text-teal-800">{r.name}</Link><span className="block text-xs text-charcoal/55">{r.designation || r.roleFamilyName}</span></> },
        { key: 'joined', label: 'Joined', render: (r) => (r.joiningDate ? formatDay(r.joiningDate) : <span className="text-charcoal/40">Not filled</span>) },
        { key: 'day', label: 'Day', align: 'right', render: (r) => r.info.day ?? '' },
        { key: 'next', label: 'Next review', render: (r) => (r.info.next ? <span className={r.info.overdue ? 'font-semibold text-[#C2410C]' : ''}>Day {r.info.next.day} · {formatDay(r.info.next.date)}{r.info.overdue ? ' · Overdue' : ''}</span> : r.info.ends ? `Ends ${formatDay(r.info.ends)}` : 'Add the joining date') },
        { key: 'reviews', label: 'Reviews', render: (r) => (r.reviews.length ? r.reviews.map((v) => `D${v.day}: ${v.recommendation}`).join(' · ') : 'None yet') },
        { key: 'score', label: 'Score now', render: (r) => <ScorePill value={r.scoreNow} /> },
        { key: 'act', label: '', render: (r) => (
          <div className="flex flex-wrap justify-end gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => setReport(r)}>Report</Button>
            <Button size="sm" variant="outline" onClick={() => open('review', r, { day: r.info.next?.day || 30, rating: '', note: '', recommendation: 'Continue' })}><CalendarClock size={13} />Review</Button>
            {data.can.confirm && <Button size="sm" variant={r.confirmRecommended ? 'orange' : 'primary'} onClick={() => open('confirm', r, { date: todayDay() })}><UserCheck size={13} />Confirm</Button>}
            <Button size="sm" variant="outline" onClick={() => open('extend', r, { days: 30 })}>Extend</Button>
            {data.can.exit && <Button size="sm" variant="danger" onClick={() => open('exit', r, { note: '' })}>Exit</Button>}
          </div>
        ) },
      ]} />
      <Modal open={Boolean(report)} onClose={() => setReport(null)} title={report ? `Probation report: ${report.name}` : ''} className="max-w-4xl">
        {report && <ProbationReport path={`/hr/joining/probation/${report.id}/report`} />}
      </Modal>
      <Modal open={Boolean(dialog)} onClose={() => !busy && setDialog(null)} title={dialog ? `${TITLES[dialog.kind]}: ${dialog.row.name}` : ''}>
        {dialog && (
          <form onSubmit={submit} className="space-y-4">
            {dialog.kind === 'review' && <>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Review" required><select className={inputClass} value={dialog.day} onChange={(e) => setDialog({ ...dialog, day: Number(e.target.value) })}>{checkpoints(dialog.row).map((c) => <option key={c.day} value={c.day}>Day {c.day}{c.done ? ' (done)' : ''}</option>)}</select></Field>
                <Field label="Recommendation"><select className={inputClass} value={dialog.recommendation} onChange={(e) => setDialog({ ...dialog, recommendation: e.target.value })}>{['Continue', 'Confirm', 'Extend', 'Exit'].map((v) => <option key={v}>{v}</option>)}</select></Field>
              </div>
              <Field label="Rating"><Rating label="Rating" value={dialog.rating} onChange={(v) => setDialog({ ...dialog, rating: v ?? '' })} /></Field>
              <Field label="What was discussed" required><textarea className={`${inputClass} min-h-[80px]`} required maxLength={1000} value={dialog.note} onChange={(e) => setDialog({ ...dialog, note: e.target.value })} /></Field>
            </>}
            {dialog.kind === 'confirm' && <>
              <p className="text-sm text-charcoal/75">{dialog.row.name} becomes Active (confirmed). Send the confirmation letter after this.</p>
              <Field label="Confirmed from" required><input className={inputClass} type="date" required value={dialog.date} onChange={(e) => setDialog({ ...dialog, date: e.target.value })} /></Field>
            </>}
            {dialog.kind === 'extend' && <Field label="Extend by (days)" required hint={dialog.row.info.ends ? `Probation now ends ${formatDay(dialog.row.info.ends)}.` : undefined}><input className={inputClass} type="number" min={1} max={180} required value={dialog.days} onChange={(e) => setDialog({ ...dialog, days: e.target.value })} /></Field>}
            {dialog.kind === 'exit' && <>
              <p className="text-sm text-charcoal/75">{dialog.row.name} goes on notice ({data.noticeProbationDays} days for probation). Then close the exit in Exit Management.</p>
              <Field label="Why probation is not confirmed" required><textarea className={`${inputClass} min-h-[80px]`} required maxLength={1000} value={dialog.note} onChange={(e) => setDialog({ ...dialog, note: e.target.value })} /></Field>
            </>}
            {saveError && <Notice tone="error">{saveError}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => setDialog(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" variant={dialog.kind === 'exit' ? 'danger' : 'primary'} disabled={busy}>{busy ? 'Saving...' : dialog.kind === 'review' ? 'Save review' : TITLES[dialog.kind]}</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

// Onboarding & TRP: the TRP scorecard and decision, the TRP plan, each joiner's checklist and the probation reviews.
export default function Onboarding() {
  const [tab, setTab, params] = useTab(TABS, params0Tab());
  const { data, error, reload } = useLoad('/hr/joining/trp');
  const [notice, setNotice] = useState('');
  const personParam = params.get('person') || '';
  const pending = data ? data.records.filter((r) => !r.locked).length : 0;
  return (
    <div className="space-y-5">
      <JourneyBar kind="hire" current="onboarding" />
      <PageHeader title="Onboarding & TRP" icon={UserCheck}>Score every joiner's Training and Review Period, decide, finish the onboarding checklist and hold the probation reviews.</PageHeader>
      {notice && <Notice tone="good">{notice}</Notice>}
      <Tabs value={tab} onChange={(key) => { setNotice(''); setTab(key); }} tabs={[
        { key: 'trp', label: 'TRP scoring', count: pending, alert: pending > 0 },
        { key: 'plan', label: 'TRP plan and criteria' },
        { key: 'checklist', label: 'Onboarding checklist' },
        { key: 'probation', label: 'Probation reviews' },
      ]} />
      {(tab === 'trp' || tab === 'plan') && (error ? <Notice tone="error">{error}</Notice> : !data ? <Loading /> : tab === 'trp'
        ? <TrpTab data={data} reload={reload} setNotice={setNotice} />
        : <PlanTab data={data} reload={reload} setNotice={setNotice} />)}
      {tab === 'checklist' && <ChecklistTab personParam={personParam} setNotice={setNotice} />}
      {tab === 'probation' && <ProbationTab setNotice={setNotice} />}
    </div>
  );
}

// A link with ?person= and no tab opens that joiner's checklist.
function params0Tab() {
  try { const p = new URLSearchParams(window.location.search); return p.get('person') ? 'checklist' : 'trp'; } catch { return 'trp'; }
}
