// Green and Red Flags: the tab on Daily reports (Admin, Manager, Doctor), the form, and "My flags" on My work today.
//   Green Flag: good work, counted at once.
//   Red Flag: a mistake. Raised -> the person can write their side -> confirmed with proof (and what to fix) or not
//   confirmed -> fix done -> closed. It counts against the person only once confirmed. No flag changes a score.
import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, Flag } from 'lucide-react';
import api from '../api/axios.js';
import useLiveEvent from '../api/useLiveEvent.js';
import Badge from '../components/ui/Badge.jsx';
import Button from '../components/ui/Button.jsx';
import { Section } from '../components/ui/Layout.jsx';
import ProofPicker from '../components/ui/ProofPicker.jsx';
import { PROOF_HELP, Chip, Proof, alertBox, field, fieldLabel, hasProof, messageOf, shortDay, todayIst, whenOf } from './shared.jsx';

// How a flag stands, in words.
const STATE = {
  given: ['Green Flag', 'green'],
  checking: ['Being checked', 'orange'],
  confirmed: ['Confirmed, fix to do', 'danger'],
  fixed: ['Fix done, to close', 'orange'],
  closed: ['Confirmed, closed', 'danger'],
  not_confirmed: ['Not confirmed', 'inactive'],
  removed: ['Removed', 'inactive'],
};
const formBody = (values, files = []) => { const body = new FormData(); Object.entries(values).forEach(([k, v]) => v !== undefined && v !== null && v !== '' && body.append(k, v)); files.forEach((f) => body.append('proof', f)); return body; };
const atIst = (local) => (local ? new Date(`${local}:00+05:30`).toISOString() : '');

// ---- Giving a flag ----
// `preset`: raised from an entry of a daily report { person, personName, report, key, label, day, note }.
export function FlagForm({ kind, people, categories, preset, onDone, onClose, showToast }) {
  const green = kind === 'green';
  const [form, setForm] = useState({ person: preset?.person || '', category: '', title: preset?.label || '', details: preset?.note || '', who: '', day: preset?.day || todayIst(), foundBy: '' });
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const roles = [...new Set(people.map((p) => p.roleLabel))];
  const options = (skip) => roles.map((role) => <optgroup key={role} label={role}>{people.filter((p) => p.roleLabel === role && p.id !== skip).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>);
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      const { data } = await api.post('/daily/flags', formBody({ kind, ...form, ...(preset?.report ? { report: preset.report, key: preset.key } : {}) }, files));
      showToast(data.message); onDone(data.flag);
    } catch (err) { showToast(messageOf(err, 'Could not save the flag. Try again.'), 'error'); setBusy(false); }
  };
  return (
    <Section title={green ? 'Give a Green Flag' : 'Raise a Red Flag'} className={green ? 'border-[#A7D3B8]' : 'border-[#FCA5A5]'}>
      <form onSubmit={save} className="space-y-3">
        {!green && <p className="text-[12.5px] text-charcoal/65">It counts against the person only after it is checked and confirmed with proof. They can write their side first.</p>}
        {preset?.report ? (
          <p className="rounded-lg bg-[#FBF7ED] px-3 py-2 text-[13px] text-charcoal"><b>{preset.personName}</b>, from the daily report of {shortDay(preset.day)}: {preset.label}</p>
        ) : (
          <div className="flex flex-wrap gap-3">
            <div className="min-w-[200px] flex-1"><label className={fieldLabel} htmlFor="flag-person">{green ? 'For whom' : 'Whose mistake'}</label>
              <select id="flag-person" required value={form.person} onChange={(e) => set({ person: e.target.value, foundBy: e.target.value === form.foundBy ? '' : form.foundBy })} className={`${field} w-full`}><option value="">Choose a person</option>{options()}</select></div>
            <div><label className={fieldLabel} htmlFor="flag-day">On which day</label><input id="flag-day" type="date" required max={todayIst()} value={form.day} onChange={(e) => set({ day: e.target.value })} className={field} /></div>
          </div>
        )}
        {green && (
          <fieldset><legend className={fieldLabel}>What kind of good work</legend>
            <div className="flex flex-wrap gap-1.5">{Object.entries(categories).map(([key, label]) => <Chip key={key} on={form.category === key} onClick={() => set({ category: key })}>{label}</Chip>)}</div>
          </fieldset>
        )}
        <div><label className={fieldLabel} htmlFor="flag-title">{green ? 'What was good' : 'What went wrong'}</label>
          <input id="flag-title" required minLength={3} maxLength={200} value={form.title} onChange={(e) => set({ title: e.target.value })} placeholder={green ? 'For example: Called the parent again late in the evening and solved the doubt' : 'For example: Wrong label on the medicine of Rahul'} className={`${field} w-full`} /></div>
        <div className="flex flex-wrap gap-3">
          <div className="min-w-[180px] flex-1"><label className={fieldLabel} htmlFor="flag-who">About which patient (optional)</label><input id="flag-who" maxLength={120} value={form.who} onChange={(e) => set({ who: e.target.value })} placeholder="Patient name or code" className={`${field} w-full`} /></div>
          {!green && !preset?.report && form.person && (
            <div className="min-w-[200px] flex-1"><label className={fieldLabel} htmlFor="flag-found">Who caught it? (optional, gets a Green Flag)</label>
              <select id="flag-found" value={form.foundBy} onChange={(e) => set({ foundBy: e.target.value })} className={`${field} w-full`}><option value="">No one / I did</option>{options(form.person)}</select></div>
          )}
        </div>
        <div><label className={fieldLabel} htmlFor="flag-details">Details (optional)</label><textarea id="flag-details" rows={2} maxLength={2000} value={form.details} onChange={(e) => set({ details: e.target.value })} className={`${field} w-full`} /></div>
        <ProofPicker label="Proof (optional): a photo or PDF" files={files} setFiles={setFiles} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant={green ? 'primary' : 'danger'} disabled={busy || (green && !form.category) || (!preset?.report && !form.person) || form.title.trim().length < 3}><Flag size={14} fill="currentColor" aria-hidden="true" />{busy ? 'Saving…' : green ? 'Give Green Flag' : 'Raise Red Flag'}</Button>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </Section>
  );
}

// ---- One flag ----
const FORMS = {
  reply: { label: 'Your side: what happened?', button: 'Save my side', variant: 'primary', need: 3 },
  confirm: { label: 'Why it is confirmed (the proof: a photo or PDF, or the details)', button: 'Confirm Red Flag', variant: 'danger', proof: true },
  reject: { label: 'Why it is not confirmed', button: 'Not confirmed', variant: 'primary', need: 3 },
  fixed: { label: 'What did you do to fix it?', button: 'Fix done', variant: 'primary', proof: true },
  close: { label: 'Note (optional)', button: 'Close Red Flag', variant: 'primary', need: 0 },
  remove: { label: 'Why is it removed?', button: 'Remove flag', variant: 'danger', need: 3 },
};
function StepForm({ flag, name, onStep, onClose }) {
  const f = FORMS[name];
  const [note, setNote] = useState(name === 'reply' ? flag.reply?.text || '' : '');
  const [fix, setFix] = useState(''); const [fixDue, setFixDue] = useState('');
  const [files, setFiles] = useState([]);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (f.proof && !hasProof({ files: files.length, note, what: name === 'fixed' ? flag.fix?.what : flag.title })) { setProblem(PROOF_HELP); return; }
    setBusy(true);
    const ok = await onStep(flag, name, formBody({ note, ...(name === 'confirm' ? { fix, fixDue: atIst(fixDue) } : {}) }, files));
    setBusy(false); if (ok) onClose();
  };
  const id = `${name}-${flag.id}`;
  return (
    <form onSubmit={submit} className="mt-2.5 space-y-2 border-t border-[#F1E9D8] pt-2.5">
      <div><label className={fieldLabel} htmlFor={id}>{f.label}</label><textarea id={id} rows={2} autoFocus maxLength={2000} value={note} onChange={(e) => { setProblem(''); setNote(e.target.value); }} className={`${field} w-full`} /></div>
      {f.proof && <ProofPicker files={files} setFiles={(next) => { setProblem(''); setFiles(next); }} />}
      {name === 'confirm' && (
        <div className="flex flex-wrap gap-3">
          <div className="min-w-[200px] flex-1"><label className={fieldLabel} htmlFor={`fix-${flag.id}`}>What has to be fixed, so it does not happen again? (optional)</label><input id={`fix-${flag.id}`} maxLength={1000} value={fix} onChange={(e) => setFix(e.target.value)} placeholder="Leave empty to close it now" className={`${field} w-full`} /></div>
          {fix.trim() && <div><label className={fieldLabel} htmlFor={`due-${flag.id}`}>By when (optional)</label><input id={`due-${flag.id}`} type="datetime-local" value={fixDue} onChange={(e) => setFixDue(e.target.value)} className={field} /></div>}
        </div>
      )}
      {problem && <p role="alert" className="text-[12.5px] font-semibold text-[#9F1D1D]">{problem}</p>}
      <div className="flex flex-wrap gap-2"><Button type="submit" size="sm" variant={f.variant} disabled={busy || (f.need && note.trim().length < f.need)}>{busy ? 'Saving…' : f.button}</Button><Button variant="ghost" size="sm" onClick={onClose}>Back</Button></div>
    </form>
  );
}

const Line = ({ title, children, tone = '' }) => <div className={`rounded-lg px-2.5 py-1.5 text-[12.5px] ${tone || 'bg-[#FBF7ED]'}`}><span className="font-semibold text-charcoal">{title}</span> {children}</div>;
export function FlagCard({ flag, onStep, showPerson = true }) {
  const [form, setForm] = useState('');
  const [more, setMore] = useState(false);
  const green = flag.kind === 'green';
  const [stateLabel, tone] = STATE[flag.state] || ['', 'default'];
  const actions = [
    ...(flag.mine && flag.state === 'checking' ? [['reply', flag.reply ? 'Change my side' : 'Write my side', 'outline']] : []),
    ...(flag.mine && flag.state === 'confirmed' && flag.fix ? [['fixed', 'Fix done', 'primary']] : []),
    ...(flag.canCheck && flag.state === 'checking' ? [['confirm', 'Confirm', 'danger'], ['reject', 'Not confirmed', 'outline']] : []),
    ...(flag.canCheck && ['confirmed', 'fixed'].includes(flag.state) ? [['close', 'Close', flag.state === 'fixed' ? 'primary' : 'outline']] : []),
    ...(flag.canCheck && ['given', 'checking'].includes(flag.state) ? [['remove', 'Remove', 'ghost']] : []),
  ];
  return (
    <li className={`rounded-xl border bg-white px-3.5 py-3 ${green ? 'border-[#A7D3B8]' : flag.counts || flag.state === 'checking' ? 'border-[#FCA5A5]' : 'border-[#E8DFCB]'} ${['removed', 'not_confirmed'].includes(flag.state) ? 'opacity-75' : ''}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={`inline-flex items-center gap-1 text-[12.5px] font-extrabold ${green ? 'text-[#1F6B41]' : 'text-[#B42318]'}`}><Flag size={14} fill="currentColor" aria-hidden="true" />{green ? 'Green Flag' : 'Red Flag'}</span>
        {(!green || flag.state !== 'given') && <Badge tone={tone}>{stateLabel}</Badge>}
        {flag.categoryLabel && <Badge tone="green">{flag.categoryLabel}</Badge>}
        <span className="ml-auto text-[12px] text-charcoal/55">{shortDay(flag.day)}</span>
      </div>
      {showPerson && <p className="mt-1.5 text-[13px] text-charcoal"><b>{flag.personName}</b> <span className="text-charcoal/60">({flag.personRole})</span></p>}
      <p className="mt-1 break-words text-[13.5px] font-bold text-charcoal">{flag.title}</p>
      {flag.who && <p className="text-[12.5px] text-charcoal/70">About: {flag.who}</p>}
      {flag.details && <p className="mt-0.5 whitespace-pre-wrap break-words text-[12.5px] text-charcoal/70">{flag.details}</p>}
      {flag.source && <p className="mt-0.5 text-[12px] text-charcoal/60">From the daily report: {flag.source.label}</p>}
      {flag.proof.length > 0 && <div className="mt-1.5"><Proof files={flag.proof} /></div>}
      <p className="mt-1 text-[12px] text-charcoal/60">{green ? 'Given' : 'Raised'} by {flag.raisedByName}, {whenOf(flag.createdAt)}</p>
      <div className="mt-2 space-y-1.5">
        {flag.reply && <Line title={`${flag.mine ? 'Your' : `${flag.personName}'s`} side:`}>{flag.reply.text}</Line>}
        {!green && flag.state === 'checking' && !flag.reply && <p className="text-[12px] text-charcoal/55">{flag.mine ? 'You can write your side before it is decided.' : `${flag.personName} has not written their side yet.`}</p>}
        {flag.decision && <Line title={flag.state === 'not_confirmed' ? `Not confirmed by ${flag.decision.byName}:` : `Confirmed by ${flag.decision.byName}:`} tone={flag.state === 'not_confirmed' ? '' : 'bg-[#FEF2F2]'}>{flag.decision.note}{flag.decision.proof?.length > 0 && <span className="mt-1 block"><Proof files={flag.decision.proof} /></span>}</Line>}
        {flag.fix && <Line title="To fix:">{flag.fix.what}{flag.fix.dueAt ? `, by ${whenOf(flag.fix.dueAt)}` : ''}</Line>}
        {flag.fixed && <Line title={`Fix done, ${whenOf(flag.fixed.at)}:`} tone="bg-[#F6FBF7]">{flag.fixed.note}{flag.fixed.proof?.length > 0 && <span className="mt-1 block"><Proof files={flag.fixed.proof} /></span>}</Line>}
        {flag.closed && flag.state === 'closed' && flag.fix && <Line title={`Closed by ${flag.closed.byName}, ${whenOf(flag.closed.at)}`}>{flag.closed.note}</Line>}
        {flag.removed && <Line title={`Removed by ${flag.removed.byName}:`}>{flag.removed.note}</Line>}
      </div>
      {form ? <StepForm flag={flag} name={form} onStep={onStep} onClose={() => setForm('')} /> : (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {actions.map(([name, label, variant]) => <Button key={name} size="sm" variant={variant} onClick={() => setForm(name)}>{label}</Button>)}
          <button type="button" aria-expanded={more} onClick={() => setMore((v) => !v)} className="ml-auto inline-flex items-center gap-1 text-[12px] font-semibold text-charcoal/60 hover:text-charcoal">History<ChevronDown size={13} className={more ? 'rotate-180' : ''} /></button>
        </div>
      )}
      {more && <ol className="mt-2 space-y-1 border-l-2 border-[#EFE3CF] pl-3 text-[12px] text-charcoal/75">{flag.log.map((l, i) => <li key={`${l.at}-${i}`}><span className="text-charcoal/50">{whenOf(l.at)}</span> {l.byName}: {l.text}</li>)}</ol>}
    </li>
  );
}

// Reads the flags (all, or of one person / day) and keeps them fresh.
export function useFlags(params = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const key = JSON.stringify(params);
  const load = useCallback(async () => {
    try { const { data: d } = await api.get('/daily/flags', { params: JSON.parse(key), skipCache: true }); setData(d); setError(''); }
    catch (err) { setError(messageOf(err, 'Could not load the flags.')); }
  }, [key]);
  useEffect(() => { load(); }, [load]);
  useLiveEvent('daily:changed', (payload) => { if (!payload || payload.flag) load(); });
  return { data, error, load };
}
export const useFlagSteps = (load, showToast) => async (flag, name, body) => {
  try { const { data } = await api.post(`/daily/flags/${flag.id}/${name}`, body); showToast(data.message); await load(); return true; }
  catch (err) { showToast(messageOf(err, 'Could not save. Try again.'), 'error'); return false; }
};

// ---- The tab on Daily reports ----
const FILTERS = [
  ['check', 'To decide', (f) => f.state === 'checking'],
  ['fix', 'Fix to close', (f) => ['confirmed', 'fixed'].includes(f.state)],
  ['green', 'Green', (f) => f.kind === 'green' && f.state === 'given'],
  ['red', 'Red, confirmed', (f) => f.kind === 'red' && f.counts],
  ['all', 'All', () => true],
];
export default function FlagsTab({ showToast }) {
  const { data, error, load } = useFlags();
  const [giving, setGiving] = useState('');
  const [pick, setPick] = useState('');
  const [person, setPerson] = useState('');
  const step = useFlagSteps(load, showToast);
  if (!data) return error ? <p role="alert" className={alertBox}>{error}</p> : <p className="text-[13px] text-charcoal/55">Loading the flags…</p>;
  const mine = data.flags.filter((f) => !person || f.person === person);
  const current = pick || (mine.some((f) => f.state === 'checking') ? 'check' : 'all');
  const shown = mine.filter(FILTERS.find(([key]) => key === current)[2]);
  const names = [...new Map(data.flags.map((f) => [f.person, f.personName])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  return (
    <div className="space-y-4">
      <p className="text-[12.5px] text-charcoal/65">A Green Flag is good work. A Red Flag is a mistake: it counts only after it is checked and confirmed with proof. A flag never cuts anyone&apos;s score by itself.</p>
      {giving ? <FlagForm kind={giving} people={data.people} categories={data.categories} showToast={showToast} onClose={() => setGiving('')} onDone={(f) => { setGiving(''); setPick(f.kind === 'green' ? 'green' : 'check'); load(); }} />
        : (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setGiving('green')}><Flag size={14} fill="currentColor" aria-hidden="true" />Give Green Flag</Button>
            <Button variant="danger" onClick={() => setGiving('red')}><Flag size={14} fill="currentColor" aria-hidden="true" />Raise Red Flag</Button>
          </div>
        )}
      <div className="flex flex-wrap items-center gap-1.5">
        {FILTERS.map(([key, name, test]) => <Chip key={key} on={current === key} onClick={() => setPick(key)}>{name} {mine.filter(test).length}</Chip>)}
        {names.length > 1 && <select aria-label="Person" value={person} onChange={(e) => setPerson(e.target.value)} className={`${field} ml-auto py-1.5`}><option value="">Everyone</option>{names.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>}
      </div>
      {shown.length === 0 ? <p className="rounded-xl border border-[#E8DFCB] bg-white px-4 py-6 text-center text-[13px] text-charcoal/60">No flag here.</p>
        : <ul className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">{shown.map((f) => <FlagCard key={f.id} flag={f} onStep={step} />)}</ul>}
      <p className="text-[12px] text-charcoal/55">Flags of the last 60 days.</p>
    </div>
  );
}

// ---- My flags (My work today) ----
export function MyFlags({ showToast }) {
  const { data, error, load } = useFlags();
  const [all, setAll] = useState(false);
  const step = useFlagSteps(load, showToast);
  if (error) return null;
  const flags = data?.flags || [];
  if (!flags.length) return null;
  const open = flags.filter((f) => ['checking', 'confirmed'].includes(f.state));
  const green = flags.filter((f) => f.kind === 'green' && f.state === 'given');
  const red = flags.filter((f) => f.kind === 'red' && f.counts);
  const rest = flags.filter((f) => !open.includes(f));
  return (
    <Section title="My flags" tone={open.length ? 'action' : undefined}>
      <p className="mb-2 flex flex-wrap gap-x-4 text-[13px]"><span className="font-semibold text-[#1F6B41]"><Flag size={13} fill="currentColor" className="mr-1 inline" aria-hidden="true" />{green.length} green</span><span className={`font-semibold ${red.length ? 'text-[#B42318]' : 'text-charcoal/60'}`}><Flag size={13} fill="currentColor" className="mr-1 inline" aria-hidden="true" />{red.length} red</span><span className="text-charcoal/55">last 60 days</span></p>
      {open.length > 0 && <ul className="space-y-2">{open.map((f) => <FlagCard key={f.id} flag={f} onStep={step} showPerson={false} />)}</ul>}
      {rest.length > 0 && <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className="mt-2 text-[12.5px] font-semibold text-sage hover:underline">{all ? 'Hide' : 'Show'} the others ({rest.length})</button>}
      {all && <ul className="mt-2 space-y-2">{rest.map((f) => <FlagCard key={f.id} flag={f} onStep={step} showPerson={false} />)}</ul>}
    </Section>
  );
}
