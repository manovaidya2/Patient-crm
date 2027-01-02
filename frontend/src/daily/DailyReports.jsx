// Daily reports: the overview (Admin, Doctor), everyone's day and reports, the given tasks, and the setup.
// The Admin and the Manager check the reports; the Doctor reads them.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronRight, FileCheck2, Flag, History, Printer, UserRound } from 'lucide-react';
import api from '../api/axios.js';
import useLiveEvent from '../api/useLiveEvent.js';
import useStaleState from '../hooks/useStaleState.js';
import Badge from '../components/ui/Badge.jsx';
import Button from '../components/ui/Button.jsx';
import Toast from '../components/ui/Toast.jsx';
import { PageHeader, Section, StatRow, StatTile } from '../components/ui/Layout.jsx';
import { useToast } from '../components/useToast.js';
import { useAuth } from '../context/AuthContext.jsx';
import { ROLES, isAdminLike } from '../constants/roles.js';
import { Chip, DayNumbers, DayParts, DayPicker, FLAG_ROW, FlagButton, FlagChoice, MarkLine, RaiseRed, SelectAll, SelectBox, StatePill, Tabs, alertBox, clockLabel, dayLabel, field, fieldLabel, flagOf, lateText, messageOf, noteBox, printPart, timeOf, whenOf } from './shared.jsx';
import Overview from './Overview.jsx';
import TasksTab from './Tasks.jsx';
import Setup from './Setup.jsx';
import FlagsTab, { FlagForm, useFlags } from './Flags.jsx';
import TeamSheet, { CountSheet } from './Sheet.jsx';

// The checklist of the day: every item with when it was done, or that it was not. Done items can be checked like any entry.
const isDone = (r) => (r.kind === 'count' ? r.count > 0 : Boolean(r.done));
function ChecklistItem({ line, mark, check }) {
  const [asking, setAsking] = useState(false);
  const id = `routine:${line.item}`; const done = isDone(line);
  return (
    <li className={`flex gap-2 border-t border-[#F1E9D8] px-2 py-1.5 text-[12.5px] ${FLAG_ROW[flagOf(mark)]}`}>
      {check?.edit && (done ? <SelectBox name={`Select: ${line.label}`} checked={check.selected.has(id)} onChange={(on) => check.toggle([id], on)} /> : <span className="w-6 shrink-0" />)}
      <div className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-3">
          <span className="min-w-0 text-charcoal">{line.label}{line.kind === 'count' && done ? <b> {line.count}</b> : ''}{line.note && <span className="block text-charcoal/60">{line.note}</span>}</span>
          <span className="flex shrink-0 items-center gap-1"><span className={`font-semibold ${done ? 'text-[#1F6B41]' : 'text-[#9F1D1D]'}`}>{done ? `done ${timeOf(line.at)}` : 'not done'}</span>
            <FlagButton name={line.label} mark={mark} check={done && check?.edit ? check : undefined} open={asking} onToggle={() => setAsking((v) => !v)} />
          </span>
        </span>
        <MarkLine mark={mark} />
        {['red', 'again'].includes(flagOf(mark)) && <RaiseRed id={id} label={line.label} check={check} />}
        {asking && check?.edit && <FlagChoice id={id} mark={mark} check={check} onClose={() => setAsking(false)} />}
      </div>
    </li>
  );
}
function Checklist({ lines, marks = [], check }) {
  const done = lines.filter(isDone);
  return (
    <Section title={`Daily checklist · ${done.length} of ${lines.length} done`}>
      {check?.edit && done.length > 1 && <SelectAll ids={done.map((r) => `routine:${r.item}`)} check={check} />}
      <ul className="grid items-start gap-x-8 sm:grid-cols-2">{lines.map((r) => <ChecklistItem key={r.item} line={r} check={check} mark={marks.find((m) => m.key === `routine:${r.item}`)} />)}</ul>
    </Section>
  );
}

// ---- Checking one person's report ----
// Sends the whole report back, for something that no single entry shows (work that is missing). Kept small: the usual
// way is to select the entries.
function WholeBack({ label, onSend }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="text-[12.5px] font-semibold text-sage hover:underline">{label}</button>;
  return (
    <form onSubmit={async (e) => { e.preventDefault(); setBusy(true); const ok = await onSend(note.trim()); setBusy(false); if (ok) { setOpen(false); setNote(''); } }}>
      <label htmlFor="review-note" className={fieldLabel}>What has to change in the report?</label>
      <textarea id="review-note" rows={2} autoFocus maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: the bank visit is missing, add it." className={`${field} w-full`} />
      <div className="mt-2 flex flex-wrap gap-2"><Button type="submit" variant="danger" disabled={busy || note.trim().length < 3}>{busy ? 'Saving…' : 'Send back whole report'}</Button><Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button></div>
    </form>
  );
}

// How far the check is and quick ways to select entries. Verifying is done in one place only, on the selected entries:
// when the last one is green the report is verified by itself. A question is left only when everything is checked and
// some entries are red: send them back, or finish with the red flags kept.
function ReviewBox({ report, ids, onSelect, send }) {
  const [busy, setBusy] = useState(false);
  const run = async (body) => { setBusy(true); const ok = await send(`/daily/reports/${report.id}/review`, body, true); setBusy(false); return ok; };
  const back = (note) => run({ action: 'return', note });
  const state = report.reviewState;
  if (state === 'verified') {
    return (
      <Section title="Verified">
        <p className="mb-2 text-[13px] text-charcoal">By {report.reviewedByName}, {whenOf(report.reviewedAt)}{report.reviewNote ? `: “${report.reviewNote}”` : ''}. The person can no longer change this day.</p>
        <WholeBack label="Send it back after all" onSend={back} />
      </Section>
    );
  }
  const flags = new Map(report.marks.map((m) => [m.key, flagOf(m)]));
  const of = (...kinds) => ids.filter((id) => kinds.includes(flags.get(id) || ''));
  const green = of('green'); const red = of('red'); const left = of('', 'again');
  const checked = green.length + red.length; const returned = state === 'returned';
  return (
    <Section tone={returned ? undefined : 'action'} title={returned ? 'Sent back' : 'Check this report'}>
      {returned && <p className="mb-3 text-[13px] text-charcoal">{report.reviewedByName}, {whenOf(report.reviewedAt)}: “{report.reviewNote}”. Waiting for {report.userName} to send it again.</p>}
      {ids.length === 0 && !returned && <div className="mb-3 flex flex-wrap items-center gap-3"><p className="text-[13px] text-charcoal">There is no work in this report to check one by one.</p><Button disabled={busy} onClick={() => run({ action: 'verify' })}>Verify report</Button></div>}
      {ids.length > 0 && (
        <div className="space-y-2.5">
          <div>
            <p className="text-[13px] text-charcoal"><b>{checked} of {ids.length}</b> checked: <span className="font-semibold text-[#1F6B41]">{green.length} green</span>, <span className={red.length ? 'font-semibold text-[#9F1D1D]' : ''}>{red.length} red</span>.</p>
            <div aria-hidden="true" className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-[#F3EEE2]"><span className="bg-[#1F6B41]" style={{ width: `${(green.length / ids.length) * 100}%` }} /><span className="bg-[#B42318]" style={{ width: `${(red.length / ids.length) * 100}%` }} /></div>
          </div>
          {left.length > 0 && !returned && <p className="text-[12.5px] text-charcoal/65">Press the flag on one entry, or select many and verify them together. When all are green, the report is verified by itself.</p>}
          {left.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {[[checked ? 'Select the rest' : 'Select all', left], ['Select red', red]].filter(([, list]) => list.length).map(([name, list]) => <Button key={name} variant="outline" size="sm" onClick={() => onSelect(list)}>{name} ({list.length})</Button>)}
            </div>
          )}
          {/* Only after a red entry was taken out of a report that was sent again: the rest is green already. */}
          {left.length === 0 && red.length === 0 && !returned && !report.marks.some((m) => m.saving) && <Button disabled={busy} onClick={() => run({ action: 'verify' })}>Everything is green, finish</Button>}
          {left.length === 0 && red.length > 0 && !returned && (
            <div>
              <p className="mb-2 text-[13px] font-semibold text-charcoal">Everything is checked. {red.length === 1 ? 'One entry is red.' : `${red.length} entries are red.`} What should happen now?</p>
              <div className="flex flex-wrap gap-2"><Button variant="danger" disabled={busy} onClick={() => onSelect(red, true)}>Send the red {red.length === 1 ? 'one' : 'ones'} back</Button><Button variant="outline" disabled={busy} onClick={() => run({ action: 'verify' })}>Finish, keep the red {red.length === 1 ? 'flag' : 'flags'}</Button></div>
            </div>
          )}
        </div>
      )}
      {!returned && <div className="mt-3"><WholeBack label="Is something missing? Send the whole report back" onSend={back} /></div>}
    </Section>
  );
}

// Stays in view while entries are selected: verify them (green flag) or send only them back, with the reason.
function SelectionBar({ keys, report, toReturn, onVerify, onReturn, onClear }) {
  const [asking, setAsking] = useState(toReturn);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const reasons = new Map(report.marks.filter((m) => flagOf(m) === 'red' && (m.note || '').length >= 3).map((m) => [m.key, m]));
  const without = keys.filter((key) => !reasons.has(key)).length;
  const submit = async (e) => { e.preventDefault(); setBusy(true); const ok = await onReturn(note.trim()); if (!ok) setBusy(false); };
  return (
    <div role="region" aria-label="Selected entries" className="sticky bottom-24 z-20 rounded-xl border border-charcoal/25 bg-white p-3 shadow-[0_6px_24px_rgba(39,50,56,0.18)] md:bottom-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto text-[13.5px] font-bold text-charcoal" aria-live="polite">{keys.length} selected</span>
        <Button disabled={busy} onClick={onVerify}><Flag size={14} fill="currentColor" aria-hidden="true" />Verify, green flag</Button>
        {!asking && <Button variant="danger" disabled={busy} onClick={() => setAsking(true)}>Send back</Button>}
        <Button variant="ghost" disabled={busy} onClick={onClear}>Clear</Button>
      </div>
      {asking && (
        <form onSubmit={submit} className="mt-2.5 border-t border-[#F1E9D8] pt-2.5">
          <label htmlFor="back-note" className={fieldLabel}>What has to be corrected?{without === 0 ? ' (optional, each one has its reason)' : ''}</label>
          <textarea id="back-note" rows={2} autoFocus maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={`${field} w-full`} />
          <div className="mt-2 flex flex-wrap gap-2"><Button type="submit" variant="danger" disabled={busy || (without > 0 && note.trim().length < 3)}>{busy ? 'Saving…' : `Send back ${keys.length} to ${report.userName}`}</Button><Button variant="ghost" disabled={busy} onClick={() => setAsking(false)}>Cancel</Button></div>
        </form>
      )}
    </div>
  );
}

// The activity log: every time the person saved something in the CRM that day, as the CRM logged it by itself.
function Saves({ personId, day }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let stale = false;
    api.get(`/daily/person/${personId}/saves`, { params: { day }, skipCache: true }).then(({ data }) => { if (!stale) setRows(data.saves); }).catch((err) => { if (!stale) setError(messageOf(err, 'Could not load the saves.')); });
    return () => { stale = true; };
  }, [personId, day]);
  if (error) return <p role="alert" className={alertBox}>{error}</p>;
  if (!rows) return <p className="text-[13px] text-charcoal/55">Loading…</p>;
  if (!rows.length) return <p className="text-[13px] text-charcoal/60">This person saved nothing in the CRM on this day.</p>;
  return <ol className="divide-y divide-[#F1E9D8]">{rows.map((r, i) => <li key={`${r.at}-${i}`} className="grid gap-x-3 py-2 text-[12.5px] sm:grid-cols-[70px_minmax(0,1fr)_minmax(0,2.5fr)]"><span className="tabular-nums text-charcoal/60">{timeOf(r.at)}</span><span className="font-semibold text-charcoal">{r.module}</span><span className="min-w-0 break-words text-charcoal/75">{r.action}: {r.summary}</span></li>)}</ol>;
}

function PersonDay({ personId, day, setDay, user, onBack, onChanged, showToast }) {
  const role = user?.role;
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [view, setView] = useState(''); // '' = picked by itself | 'eod' | 'live' | 'saves' | a slot key
  const [slotReport, setSlotReport] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [toReturn, setToReturn] = useState(false); // the bar opens on the reason for sending back
  const page = useRef(null);
  const [raising, setRaising] = useState(null); // an entry being turned into a Red Flag
  const raiseBox = useRef(null);
  const queue = useRef(Promise.resolve()); const flying = useRef(0); // saves of the check go one after another
  const load = useCallback(async () => {
    try {
      const { data: d } = await api.get(`/daily/person/${personId}`, { params: day ? { day } : {}, skipCache: true });
      // While flags are still being saved, the ones on the screen are newer than the ones just read.
      setData((old) => (flying.current && old?.eod.report && old.eod.report.id === d.eod.report?.id ? { ...d, eod: old.eod } : d)); setError('');
    }
    catch (err) { setError(messageOf(err, 'Could not load this person\'s day.')); }
  }, [personId, day]);
  useEffect(() => { setView(''); setSelected(new Set()); setRaising(null); load(); }, [load]);
  const flagsOfDay = useFlags({ person: personId, ...(day ? { day } : {}) });
  useEffect(() => { if (raising) raiseBox.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); }, [raising]);
  useLiveEvent('daily:changed', (payload) => { if (!payload?.user || payload.user === personId) load(); });

  const eod = data?.eod.report || null;
  const current = view || (eod ? 'eod' : 'live');
  const slot = data?.slots.find((s) => s.key === current && s.report);
  const slotId = slot?.report.id || '';
  // The first report of the day shows the day's work: what there is to do, and how much of it is done.
  const plan = Boolean(slot) && data.slots[0]?.key === slot.key;
  useEffect(() => {
    setSlotReport(null);
    if (!slotId) return undefined;
    let stale = false;
    api.get(`/daily/reports/${slotId}`, { skipCache: true }).then(({ data: d }) => { if (!stale) setSlotReport(d.report); }).catch((err) => { if (!stale) setError(messageOf(err, 'Could not load this report.')); });
    return () => { stale = true; };
  }, [slotId]);

  const setEod = (report) => { setData((old) => (old?.eod.report?.id === report.id ? { ...old, eod: { ...old.eod, report, state: report.reviewState || 'waiting' } } : old)); onChanged(); };
  // Saves a step of the check. The server's answer is shown once nothing else is on its way.
  const send = (path, body, tell) => {
    flying.current += 1;
    const job = queue.current.then(async () => {
      try {
        const { data: d } = await api.post(path, body);
        flying.current -= 1;
        if (tell || d.verified) showToast(d.message);
        if (!flying.current) setEod(d.report);
        return true;
      } catch (err) {
        flying.current -= 1;
        showToast(messageOf(err, 'Could not save the check. Try again.'), 'error');
        if (!flying.current) load();
        return false;
      }
    });
    queue.current = job;
    return job;
  };
  // A flag shows at once and is saved behind it.
  const flag = (keys, next, note = '') => {
    const set = new Set(keys); const at = new Date().toISOString();
    setData((old) => {
      const report = old?.eod.report; if (!report) return old;
      const was = new Map(report.marks.map((m) => [m.key, m]));
      const made = (key) => (next === 'red' && flagOf(was.get(key)) === 'red' ? { ...was.get(key), note: note || was.get(key).note } : { key, label: '', note: next === 'red' ? note : '', byName: user?.name || '', at, flag: next, saving: true });
      return { ...old, eod: { ...old.eod, report: { ...report, marks: [...report.marks.filter((m) => !set.has(m.key)), ...(next ? keys.map(made) : [])] } } };
    });
    return send(`/daily/reports/${eod.id}/marks`, { keys, flag: next, note }, keys.length > 1);
  };
  const toggle = (keys, on) => setSelected((old) => { const next = new Set(old); keys.forEach((k) => (on ? next.add(k) : next.delete(k))); return next; });
  const leave = async (remove) => {
    try { const { data: d } = await api.post(`/daily/person/${personId}/leave`, { day: data.day, remove }); showToast(d.message); await load(); onChanged(); }
    catch (err) { showToast(messageOf(err, 'Could not save. Try again.'), 'error'); }
  };

  const back = <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm font-medium text-sage hover:text-charcoal print:hidden"><ArrowLeft size={15} />Back to Daily reports</button>;
  if (!data) return <div className="space-y-3">{back}{error ? <p role="alert" className={alertBox}>{error}</p> : <p className="text-[13px] text-charcoal/55">Loading…</p>}</div>;

  const mayCheck = data.can.check;
  const ids = eod ? [...new Set(eod.log.map((r) => r.id))] : [];
  const picked = ids.filter((id) => selected.has(id)); // an entry that is gone since is not selected any more
  // Red Flags already raised from this report's entries, by entry.
  const raised = new Map((flagsOfDay.data?.flags || []).filter((f) => f.kind === 'red' && f.source?.report === eod?.id && f.state !== 'removed').map((f) => [f.source.key, f.state === 'checking' ? 'being checked' : f.state === 'not_confirmed' ? 'not confirmed' : 'confirmed']));
  const raiseFlag = { raise: (key, label) => setRaising({ person: personId, personName: data.person.name, report: eod.id, key, label, day: data.day, note: eod.marks.find((m) => m.key === key)?.note || '' }), raisedFor: (key) => raised.get(key) || '' };
  const check = current === 'eod' && mayCheck ? { ...(eod.reviewState !== 'verified' ? { edit: true, selected, toggle, flag } : { selected }), ...raiseFlag } : undefined;
  const select = (list, back = false) => { setToReturn(back); setSelected(new Set(list)); };
  const clear = () => select([]);
  const views = [
    ...(eod ? [['eod', 'End-of-day report']] : []),
    ['live', data.isToday ? 'Live now' : 'Whole day'],
    ...data.slots.filter((s) => s.report).map((s) => [s.key, `${s.label}, ${clockLabel(s.time)}`]),
  ];
  const shown = current === 'eod' ? eod : current === 'live' ? { ...data.live, marks: eod?.marks || [] } : slotReport;

  return (
    <div className="space-y-4">
      <div>{back}</div>
      <PageHeader icon={UserRound} title={data.person.name} subtitle={`${data.person.roleLabel} · ${dayLabel(data.day)}`}
        actions={<><StatePill state={data.eod.state} /><DayPicker day={data.day} today={data.today} onChange={setDay} /></>} />
      {error && <p role="alert" className={alertBox}>{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 print:hidden">
        {/* The reports of the day on the left; the CRM's own trail and the actions on the right. */}
        <div role="group" aria-label="What to show" className="flex flex-wrap items-center gap-1.5">
          {views.map(([key, label]) => <Chip key={key} on={current === key} onClick={() => setView(key)}>{label}</Chip>)}
          <span aria-hidden="true" className="mx-1 h-5 w-px bg-cardline" />
          <Chip on={current === 'saves'} onClick={() => setView('saves')}><History size={13} className="-mt-0.5 mr-1 inline" aria-hidden="true" />Activity log</Chip>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {mayCheck && !eod && !data.off && <Button variant="outline" size="sm" onClick={() => leave(Boolean(data.leave))}>{data.leave ? 'Remove leave' : 'Mark on leave'}</Button>}
          <Button variant="outline" size="sm" disabled={!shown && current !== 'saves'} onClick={() => { if (!printPart(page.current, `${data.person.name}, ${dayLabel(data.day)}`)) showToast('The browser blocked the print window. Allow pop-ups for this site.', 'error'); }}><Printer size={14} />Print or save PDF</Button>
        </div>
      </div>
      {raising && <div ref={raiseBox}><FlagForm kind="red" people={[]} categories={{}} preset={raising} showToast={showToast} onClose={() => setRaising(null)} onDone={() => { setRaising(null); flagsOfDay.load(); }} /></div>}
      {current === 'eod' && mayCheck && <ReviewBox report={eod} ids={ids} send={send} onSelect={select} />}

      <div ref={page} className="space-y-4">
        {current === 'saves' && (
          <Section title="Activity log" icon={History}>
            <p className={`${noteBox} mb-3`}>Every time {data.person.name} saved something in the CRM on this day, with the time and the page. The CRM writes this by itself, so it shows what was really done and when. Use it to cross-check the report.</p>
            <Saves personId={personId} day={data.day} />
          </Section>
        )}
        {current !== 'saves' && !shown && <p className="text-[13px] text-charcoal/55">Loading the report…</p>}
        {current !== 'saves' && shown && (
          <>
            {current === 'eod' && <p className="text-[13px] text-charcoal/75">Sent {whenOf(eod.sentAt)}{eod.late ? <span className="font-semibold text-[#7C5B2E]">, {lateText(eod.lateByMinutes)}</span> : ''}.{data.eod.optional ? ' A report was not needed on this day.' : ''}</p>}
            {current === 'eod' && eod.remark && <p className={`${noteBox} whitespace-pre-wrap break-words`}>“{eod.remark}”</p>}
            {slot && <p className={noteBox}><b>{slot.label}, {clockLabel(slot.time)}.</b> Sent by the system by itself{shown.takenAt ? `, ${whenOf(shown.takenAt)}` : ''}. It holds the work up to {timeOf(shown.asOf)}.{shown.sheet?.lateAt ? ` It was taken late (the system was not running at ${clockLabel(slot.time)}), so the work to do is counted as it stood at ${timeOf(shown.sheet.lateAt)}.` : ''}</p>}
            {current === 'live' && !eod && data.eod.optional && <p className="text-[13px] text-charcoal/75">{data.leave ? 'On leave on this day' : data.ownOff ? 'Weekly off on this day' : 'The clinic is closed on this day'}: a report is not needed, but it can be sent.</p>}
            {current === 'live' && !eod && data.eod.state === 'not_sent' && <p className="text-[13px] font-semibold text-[#9F1D1D]">No end-of-day report was sent. It was due by {clockLabel(data.eod.time)}.</p>}
            <DayNumbers content={shown} plan={plan} />
            <CountSheet sheet={shown.sheet} />
            <DayParts key={current} plan={plan} title={plan ? `Work done by ${timeOf(shown.asOf)}` : 'Work done in the CRM'} empty={plan ? 'Nothing was done in the CRM before this report.' : undefined} content={shown} live={current === 'live' && data.isToday} marks={shown.marks} role={role} check={check} />
            {shown.routine.length > 0 && <Checklist lines={shown.routine} marks={shown.marks} check={check} />}
          </>
        )}
        {current === 'eod' && eod.returns.length > 0 && (
          <Section title="Earlier rounds">
            <ul className="space-y-1.5 text-[12.5px] text-charcoal">
              {eod.revisions.map((v, i) => <li key={`v${v.sentAt}-${i}`}>Copy {i + 1}, sent {whenOf(v.sentAt)}: {v.totals.done} done{v.remark ? `, “${v.remark}”` : ''}</li>)}
              {eod.returns.map((r, i) => <li key={`r${r.at}-${i}`}>{r.byName} sent it back {whenOf(r.at)}: “{r.note}”. {r.resentAt ? `Sent again ${whenOf(r.resentAt)}.` : 'Not sent again yet.'}</li>)}
            </ul>
          </Section>
        )}
      </div>
      {check?.edit && picked.length > 0 && (
        <SelectionBar key={String(toReturn)} keys={picked} report={eod} toReturn={toReturn} onClear={clear} onVerify={() => { flag(picked, 'green'); clear(); }}
          onReturn={async (note) => { const ok = await send(`/daily/reports/${eod.id}/review`, { action: 'return', keys: picked, note }, true); if (ok) clear(); return ok; }} />
      )}
    </div>
  );
}

// ---- Everyone on one day ----
const FILTERS = { waiting: 'Waiting for check', verified: 'Verified', returned: 'Sent back', not_sent: 'Not sent' };
const COLS = 'sm:grid sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1.1fr)_minmax(0,1.6fr)_minmax(0,0.6fr)_minmax(0,1.9fr)_16px]';

function PersonRow({ person, onOpen }) {
  const { eod } = person; const s = person.latest?.summary; const p = person.latest?.pending; const c = person.latest?.count;
  return (
    <li>
      <button type="button" onClick={() => onOpen(person.id)} className={`flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2 py-2.5 text-left text-[12.5px] text-charcoal/75 transition hover:bg-[#FBF7ED] ${COLS}`}>
        <span className="w-full min-w-0 truncate text-[13.5px] font-bold text-charcoal sm:w-auto">{person.name}</span>
        <span>{s ? <><span className="font-bold tabular-nums text-charcoal">{s.done}</span> done{s.own ? ` + ${s.own} extra` : ''}{c?.todo > 0 && <span className="block text-[11.5px] tabular-nums text-charcoal/60">today’s work {c.done}/{c.todo} · {c.pct}%</span>}</> : '–'}</span>
        <span className="tabular-nums">{!p ? '–' : p.before === undefined ? `${p.total} pending` : <><span className={p.today ? 'font-bold text-[#C2410C]' : ''}>{p.today} of today</span>, <span className={p.before ? 'font-bold text-[#9F1D1D]' : ''}>{p.before} from before</span></>}</span>
        <span className="tabular-nums">{s ? `${s.calls} calls` : ''}</span>
        <span className="flex flex-wrap items-center gap-1.5">
          <StatePill state={eod.state} />
          {eod.report && <span>{timeOf(eod.report.sentAt)}</span>}
          {eod.report?.late && <Badge tone="amber">{lateText(eod.report.lateByMinutes)}</Badge>}
          {eod.marks > 0 && <span className="inline-flex items-center gap-1 font-semibold text-[#9F1D1D]"><Flag size={12} />{eod.marks} red</span>}
        </span>
        <ChevronRight size={16} className="ml-auto shrink-0 text-charcoal/40" />
      </button>
    </li>
  );
}

export default function DailyReports() {
  const { user } = useAuth();
  const senior = [ROLES.ADMIN, ROLES.DOCTOR].includes(user?.role);
  const boss = isAdminLike(user);
  const { toasts, showToast, dismissToast } = useToast();
  const navigate = useNavigate(); const location = useLocation();
  const [params, setParams] = useSearchParams();
  const tabs = [...(senior ? ['overview'] : []), 'people', 'sheet', 'tasks', 'flags', ...(boss ? ['setup'] : [])];
  const tab = tabs.includes(params.get('tab')) ? params.get('tab') : tabs[0];
  // An open person is a page of its own in the browser's history: one Back returns to the list, on the same tab.
  const person = params.get('person') ? { id: params.get('person'), day: /^\d{4}-\d{2}-\d{2}$/.test(params.get('day') || '') ? params.get('day') : '' } : null;
  const setTab = (next) => setParams({ tab: next }, { replace: true });
  const open = (id, onDay) => setParams({ tab, person: id, ...(onDay ? { day: onDay } : {}) }, { state: { fromList: true } });
  const setPersonDay = (next) => setParams({ tab, person: person.id, ...(next ? { day: next } : {}) }, { replace: true, state: location.state });
  const close = () => (location.state?.fromList ? navigate(-1) : setParams({ tab }, { replace: true }));
  const [day, setDay] = useState('');
  const [data, setData] = useStaleState(`daily-team|${day}`, null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');

  const load = useCallback(async () => {
    try { const { data: d } = await api.get('/daily/team', { params: day ? { day } : {}, skipCache: true }); setData(d); setError(''); }
    catch (err) { setError(messageOf(err, 'Could not load the reports.')); }
  }, [day, setData]);
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);
  useLiveEvent('daily:changed', () => load());
  // A report the system sent by itself: said here, so nobody has to look for it.
  useLiveEvent('daily:report', (sent) => { if (sent?.label) showToast(`${sent.label} (${clockLabel(sent.time)}) is in: sent by the system for ${sent.people} ${sent.people === 1 ? 'person' : 'people'}. See it under “Count sheet”.`); });

  const groups = useMemo(() => (data?.roles || []).map((g) => ({ ...g, people: g.people.filter((p) => !filter || p.eod.state === filter) })).filter((g) => g.people.length), [data, filter]);
  const pick = (state) => setFilter((old) => (old === state ? '' : state));
  const s = data?.summary;

  return (
    <div className="space-y-4">
      {/* The list has the page's heading and tabs; an open person is shown alone, as a page of its own. */}
      {!person && <PageHeader icon={FileCheck2} title="Daily reports" subtitle={boss ? 'Who did what, when and for whom. Open a person to check their report.' : 'Who did what, when and for whom.'}
        actions={tab === 'people' && data ? <DayPicker day={data.day} today={data.today} onChange={(d) => { setDay(d === data.today ? '' : d); setFilter(''); }} /> : null} />}
      {!person && <Tabs label="Daily reports" value={tab} onChange={setTab} tabs={[...(senior ? [['overview', 'Overview', 0]] : []), ['people', 'People', boss ? s?.waiting || 0 : 0], ['sheet', 'Count sheet', 0], ['tasks', 'Tasks', s?.tasksToCheck || 0], ['flags', 'Flags', 0], ...(boss ? [['setup', 'Setup', 0]] : [])]} />}

      {person && <PersonDay key={person.id} personId={person.id} day={person.day} setDay={setPersonDay} user={user} onBack={close} onChanged={load} showToast={showToast} />}
      {!person && tab === 'overview' && <Overview role={user?.role} onPerson={open} showToast={showToast} />}
      {!person && tab === 'sheet' && <TeamSheet onPerson={open} showToast={showToast} />}
      {!person && tab === 'tasks' && <TasksTab showToast={showToast} />}
      {!person && tab === 'flags' && <FlagsTab showToast={showToast} />}
      {!person && tab === 'setup' && <Setup showToast={showToast} />}

      {!person && tab === 'people' && (
        <>
          {error && <p role="alert" className={alertBox}>{error}</p>}
          {!data && !error && <p className="text-[13px] text-charcoal/55">Loading the reports…</p>}
          {data && (
            <>
              <p className="text-[13px] font-semibold text-charcoal">{dayLabel(data.day)}</p>
              {data.off && <p className={noteBox}>The clinic is closed on this day. A report is not needed, but anyone who worked can send one.{data.working > 0 ? ` ${data.working} ${data.working === 1 ? 'person has' : 'people have'} their weekly off on another day, so they work and report today.` : ''}</p>}
              <StatRow min={140}>
                <StatTile label={FILTERS.waiting} value={s.waiting} tone={s.waiting ? 'orange' : 'plain'} onClick={() => pick('waiting')} active={filter === 'waiting'} />
                <StatTile label={FILTERS.verified} value={s.verified} tone={s.verified ? 'green' : 'plain'} onClick={() => pick('verified')} active={filter === 'verified'} />
                <StatTile label={FILTERS.returned} value={s.returned} onClick={() => pick('returned')} active={filter === 'returned'} />
                <StatTile label={FILTERS.not_sent} value={s.notSent} tone={s.notSent ? 'red' : 'plain'} onClick={() => pick('not_sent')} active={filter === 'not_sent'} />
              </StatRow>
              {filter && <p className="text-[12.5px] text-charcoal/65">Showing: {FILTERS[filter]}. <button type="button" onClick={() => setFilter('')} className="font-semibold text-sage hover:underline">Show everyone</button></p>}
              {groups.length === 0 && <p className="rounded-xl border border-[#E8DFCB] bg-white px-4 py-6 text-center text-[13px] text-charcoal/60">{filter ? 'No one is in this group on this day.' : 'No one is in the reporting teams yet.'}</p>}
              {groups.length > 0 && (
                <Section>
                  <div className={`hidden gap-x-3 px-2 pb-1 text-[11.5px] font-semibold text-charcoal/55 ${COLS}`}><span>Name</span><span>Done, by the last report</span><span>Still pending</span><span>Calls</span><span>End-of-day report, by {clockLabel(data.eod.time)}</span><span /></div>
                  {groups.map((group) => (
                    <div key={group.role} className="border-t border-[#E8DFCB] pb-1 pt-2.5">
                      <h3 className="px-2 text-[12px] font-bold text-sage">{group.label}</h3>
                      <ul className="divide-y divide-[#F1E9D8]">{group.people.map((p) => <PersonRow key={p.id} person={p} onOpen={(id) => open(id, data.day)} />)}</ul>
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
