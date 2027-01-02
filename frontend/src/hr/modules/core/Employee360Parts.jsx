import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Check, Download, FileText, LogOut, MessageSquarePlus, Minus, Target, Upload } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import { formatDay, formatMoney } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import { errorText } from '../../useHr.js';
import { Detail, Field, Notice, Panel, inputClass } from '../../components/HrUi.jsx';
import { linkOf } from './HrDashboard.jsx';
import StepTrack from '../../components/StepTrack.jsx';

// Quick links from a person to the pages where HR acts on them (each page opens with this person chosen).
export function ActionBar({ person }) {
  const q = `person=${encodeURIComponent(person.id)}`;
  const actions = [
    { to: `${HR_PAGES.attendance}?${q}`, icon: CalendarDays, label: 'Attendance & leave' },
    { to: `${HR_PAGES.performance}?${q}`, icon: Target, label: 'Feedback & KPIs' },
    { to: `${HR_PAGES.letters}?${q}`, icon: FileText, label: 'Letter' },
    { to: `${HR_PAGES.culture}?${q}`, icon: MessageSquarePlus, label: 'Kudos' },
    ...(person.status !== 'exited' ? [{ to: `${HR_PAGES.exits}?${q}&new=1`, icon: LogOut, label: 'Start exit', danger: true }] : []),
  ];
  return (
    <div className="flex flex-wrap gap-2">
      {actions.map(({ to, icon: Icon, label, danger }) => (
        <Link key={label} to={to} className={`inline-flex items-center gap-1.5 rounded-[10px] border bg-white px-3 py-1.5 text-xs font-bold transition hover:border-sage/60 ${danger ? 'border-[#EBC4BD] text-[#8C3B2E]' : 'border-cardline text-charcoal'}`}><Icon size={13} aria-hidden="true" />{label}</Link>
      ))}
    </div>
  );
}

// The person's journey (the sample's bar on the 360° profile): hired, probation, working, exit.
export function EmployeeJourney({ person }) {
  const months = person.joiningDate ? Math.max(0, Math.floor((Date.now() - new Date(`${person.joiningDate}T00:00:00`).getTime()) / (30.44 * 86400000))) : null;
  const exiting = person.status === 'notice' || person.status === 'exited';
  const steps = [
    { label: 'Hired', sub: person.candidateId ? 'Through hiring' : person.hasLogin ? `From ${person.systemName}` : 'Added by HR', state: 'done' },
    { label: 'Joined', sub: person.joiningDate ? formatDay(person.joiningDate) : 'Date not filled', state: person.joiningDate ? 'done' : '' },
    { label: 'Probation', sub: person.confirmationDate ? `Confirmed ${formatDay(person.confirmationDate)}` : person.status === 'probation' ? (person.probationEnds ? `Ends ${formatDay(person.probationEnds)}` : 'In probation') : '—', state: person.status === 'probation' ? 'now' : person.confirmationDate || ['active', 'notice', 'on_leave', 'exited'].includes(person.status) ? 'done' : '' },
    { label: 'Working', sub: person.status === 'exited' ? 'Exited' : months !== null ? `${months} month${months === 1 ? '' : 's'}` : '—', state: ['active', 'on_leave'].includes(person.status) ? 'now' : exiting ? 'done' : '' },
    { label: 'Exit', sub: person.exitDate ? `Last day ${formatDay(person.exitDate)}` : '—', state: person.status === 'exited' ? 'done' : person.status === 'notice' ? 'now' : '' },
  ];
  return <StepTrack title="Journey" steps={steps.map((step) => ({ ...step, key: step.label }))} />;
}

// Salary and bank (confidential: the HR team and the Super Admin).
export function PayPanel({ person }) {
  const gross = (person.pay.basic || 0) + (person.pay.hra || 0) + (person.pay.allowance || 0);
  const masked = person.bank.accountNumber ? `•••• ${person.bank.accountNumber.slice(-4)}` : '';
  return (
    <Panel title="Pay" hint="Confidential. Payslips are in Payroll & Incentives." action={<Link to={HR_PAGES.payroll} className="text-xs font-bold text-sage hover:text-charcoal">Payroll</Link>}>
      <dl className="grid gap-4 sm:grid-cols-4">
        <Detail label="CTC a month">{person.pay.ctc ? formatMoney(person.pay.ctc) : ''}</Detail>
        <Detail label="Basic">{person.pay.basic ? formatMoney(person.pay.basic) : ''}</Detail>
        <Detail label="HRA">{person.pay.hra ? formatMoney(person.pay.hra) : ''}</Detail>
        <Detail label="Allowances">{person.pay.allowance ? formatMoney(person.pay.allowance) : ''}</Detail>
        <Detail label="Gross">{gross ? formatMoney(gross) : ''}</Detail>
        <Detail label="Bank">{[person.bank.bankName, masked].filter(Boolean).join(' · ')}</Detail>
        <Detail label="IFSC">{person.bank.ifsc}</Detail>
        <Detail label="PAN">{person.bank.pan}</Detail>
      </dl>
    </Panel>
  );
}

// Joining documents: mark each received / not needed, upload and open the copy.
export function DocumentsPanel({ person, onSaved }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const fileRef = useRef(null);
  const [uploadFor, setUploadFor] = useState('');
  const received = person.documents.filter((d) => d.status !== 'pending').length;

  const setStatus = async (name, status) => {
    setBusy(name); setError('');
    try { const { data } = await api.patch(`/hr/employees/${person.id}/documents`, { name, status }); onSaved(data.person); } catch (err) { setError(errorText(err)); } finally { setBusy(''); }
  };
  const pickFile = (name) => { setUploadFor(name); fileRef.current?.click(); };
  const upload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !uploadFor) return;
    const form = new FormData();
    form.append('name', uploadFor);
    form.append('file', file);
    setBusy(uploadFor); setError('');
    try { const { data } = await api.post(`/hr/employees/${person.id}/documents/file`, form); onSaved(data.person); } catch (err) { setError(errorText(err, 'The file could not be uploaded.')); } finally { setBusy(''); setUploadFor(''); }
  };
  const open = async (name) => {
    try {
      const { data } = await api.get(`/hr/employees/${person.id}/documents/file`, { params: { name }, responseType: 'blob', skipCache: true });
      const url = URL.createObjectURL(data);
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) { setError(errorText(err, 'The file could not be opened.')); }
  };

  return (
    <Panel title="Documents" hint={`${received} of ${person.documents.length} in`}>
      <input ref={fileRef} type="file" className="hidden" accept="image/*,application/pdf,.doc,.docx" onChange={upload} />
      <div className="mb-3 h-1.5 rounded-full bg-[#F1EBDD]"><div className={`h-full rounded-full ${received === person.documents.length ? 'bg-[#2F7D55]' : 'bg-[#D9A441]'}`} style={{ width: `${(received / Math.max(person.documents.length, 1)) * 100}%` }} /></div>
      {error && <div className="mb-2"><Notice tone="error">{error}</Notice></div>}
      <ul className="divide-y divide-[#F0E8D8]">
        {person.documents.map((doc) => (
          <li key={doc.name} className="flex flex-wrap items-center gap-2 py-2">
            <span className="flex min-w-0 flex-1 items-center gap-2 text-[13px]">
              {doc.status === 'received' ? <Check size={14} className="shrink-0 text-[#2F7D55]" aria-hidden="true" /> : doc.status === 'not_needed' ? <Minus size={14} className="shrink-0 text-charcoal/35" aria-hidden="true" /> : <span className="h-2 w-2 shrink-0 rounded-full bg-[#D9A441]" aria-hidden="true" />}
              <span className={doc.status === 'pending' ? 'text-charcoal' : 'text-charcoal/70'}>{doc.name}</span>
              {doc.status === 'not_needed' && <Badge tone="default">Not needed</Badge>}
            </span>
            <span className="flex gap-1.5">
              {doc.hasFile && <Button size="sm" variant="ghost" onClick={() => open(doc.name)} aria-label={`Open ${doc.name}`}><Download size={13} /></Button>}
              <Button size="sm" variant="outline" disabled={busy === doc.name} onClick={() => pickFile(doc.name)}><Upload size={13} />{doc.hasFile ? 'Replace' : 'Upload'}</Button>
              <select aria-label={`${doc.name} status`} disabled={busy === doc.name} className="rounded-lg border border-cardline bg-white px-2 py-1 text-xs" value={doc.status} onChange={(event) => setStatus(doc.name, event.target.value)}>
                <option value="pending">Pending</option><option value="received">Received</option><option value="not_needed">Not needed</option>
              </select>
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

const TONE = { good: 'text-[#1F6B41]', warn: 'text-[#8A5A12]', bad: 'text-[#9F1D1D]' };
// Every module's records of this person (GET /hr/employees/:id/360), shown section by section.
export function ModuleSections({ personId }) {
  const [sections, setSections] = useState(null);
  useEffect(() => {
    let live = true;
    api.get(`/hr/employees/${personId}/360`, { skipCache: true }).then(({ data }) => { if (live) setSections(data.sections || []); }).catch(() => { if (live) setSections([]); });
    return () => { live = false; };
  }, [personId]);
  if (!sections?.length) return null;
  return (
    <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
      {sections.map((section) => (
        <Panel key={section.key || section.title} title={section.title} action={linkOf(section.link) ? <Link to={linkOf(section.link)} className="text-xs font-bold text-sage hover:text-charcoal">Open</Link> : null}>
          {(section.rows || []).length === 0 ? <p className="text-[13px] text-charcoal/50">Nothing yet.</p> : (
            <dl className="space-y-2">
              {section.rows.map((row, index) => (
                <div key={`${row.label}-${index}`} className="flex items-start justify-between gap-3 text-[13px]">
                  <dt className="min-w-0 text-charcoal/60">{row.label}{row.sub && <span className="block text-[11.5px] text-charcoal/45">{row.sub}</span>}</dt>
                  <dd className={`shrink-0 text-right font-semibold ${TONE[row.tone] || 'text-charcoal'}`}>{String(row.value ?? '—')}</dd>
                </div>
              ))}
            </dl>
          )}
        </Panel>
      ))}
    </div>
  );
}

// The exceptions of an employee's life (asked 2026-12-11): hired but did not come, rehire after leaving, never
// rehire. `can.admin`: the HR Admin / Super Admin. `onSaved(person, message)`.
export function LifecycleActions({ person, isAdmin, onSaved }) {
  const [dialog, setDialog] = useState(''); // didNotJoin | rehire | dnr
  const [form, setForm] = useState({ note: '', joiningDate: '', switchLogin: false, reason: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const recentJoiner = person.status === 'probation' && person.joiningDate && (Date.now() - new Date(`${person.joiningDate}T00:00:00`).getTime()) <= 30 * 86400000;
  const open = (kind) => { setError(''); setForm({ note: '', joiningDate: '', switchLogin: kind === 'didNotJoin' ? Boolean(isAdmin && person.loginActive) : Boolean(isAdmin && person.hasLogin && !person.loginActive), reason: '' }); setDialog(kind); };
  const run = async (path, body, message) => {
    setBusy(true); setError('');
    try { const { data } = await api.post(`/hr/employees/${person.id}/${path}`, body); setDialog(''); onSaved(data.person, `${message}${data.done?.length ? ` ${data.done.join(', ')}.` : ''}`); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {recentJoiner && <Button size="sm" variant="outline" onClick={() => open('didNotJoin')}>Did not join</Button>}
        {isAdmin && person.status === 'exited' && <Button size="sm" variant="outline" onClick={() => open('rehire')}>Rehire</Button>}
        {isAdmin && (person.status === 'exited' || person.doNotRehire) && <Button size="sm" variant="ghost" onClick={() => open('dnr')}>{person.doNotRehire ? 'Remove do not rehire' : 'Do not rehire'}</Button>}
      </div>
      {dialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3">
          <div className="absolute inset-0 bg-charcoal/35 backdrop-blur-sm" onClick={() => !busy && setDialog('')} aria-hidden="true" />
          <form role="dialog" aria-modal="true" onSubmit={(e) => {
            e.preventDefault();
            if (dialog === 'didNotJoin') run('did-not-join', { note: form.note, switchOffLogin: form.switchLogin }, `${person.name} marked "did not join".`);
            else if (dialog === 'rehire') run('rehire', { joiningDate: form.joiningDate, note: form.note, switchOnLogin: form.switchLogin }, `${person.name} rehired.`);
            else run('do-not-rehire', { on: !person.doNotRehire, reason: form.reason }, person.doNotRehire ? 'Do not rehire removed.' : 'Marked do not rehire.');
          }} className="app-dialog relative w-full max-w-md space-y-4 rounded-xl2 border border-cardline bg-offwhite-100 p-5 shadow-card">
            <h2 className="font-display text-lg font-bold text-charcoal">{dialog === 'didNotJoin' ? `${person.name} did not join` : dialog === 'rehire' ? `Rehire ${person.name}` : person.doNotRehire ? 'Remove do not rehire' : `Do not rehire ${person.name}`}</h2>
            {dialog === 'didNotJoin' && <p className="text-sm text-charcoal/75">For someone who never came, or left in the first days. They are closed as Exited, the manpower request gets the place back, and the candidate is marked Dropped. Nothing is deleted.</p>}
            {dialog === 'rehire' && <p className="text-sm text-charcoal/75">The earlier spell ({formatDay(person.joiningDate)} to {formatDay(person.exitDate)}) is kept. They start again on probation from the new joining date.</p>}
            {dialog === 'rehire' && <Field label="New joining date" required><input type="date" required className={inputClass} value={form.joiningDate} onChange={set('joiningDate')} /></Field>}
            {dialog === 'dnr' && !person.doNotRehire && <Field label="Why" required><input required maxLength={300} className={inputClass} value={form.reason} onChange={set('reason')} placeholder="e.g. Left without notice twice" /></Field>}
            {dialog !== 'dnr' && <Field label="Note"><input maxLength={300} className={inputClass} value={form.note} onChange={set('note')} /></Field>}
            {isAdmin && person.hasLogin && dialog !== 'dnr' && (
              <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" className="h-4 w-4 accent-teal-700" checked={form.switchLogin} onChange={(e) => setForm((prev) => ({ ...prev, switchLogin: e.target.checked }))} />{dialog === 'didNotJoin' ? `Switch off their ${person.systemName} login` : `Switch their ${person.systemName} login back on`}</label>
            )}
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => setDialog('')} disabled={busy}>Cancel</Button>
              <Button type="submit" variant={dialog === 'rehire' || person.doNotRehire ? 'primary' : 'danger'} disabled={busy}>{busy ? 'Saving...' : dialog === 'didNotJoin' ? 'Mark did not join' : dialog === 'rehire' ? 'Rehire' : person.doNotRehire ? 'Remove' : 'Mark do not rehire'}</Button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}

// Why they left, the never-rehire mark, and earlier spells of work.
export function LeavingPanel({ person }) {
  if (!person.exitReason && !person.doNotRehire && !person.pastSpells?.length) return null;
  return (
    <Panel title="Leaving and earlier spells">
      <dl className="space-y-2.5 text-[13px]">
        {person.exitReason && <div><dt className="text-charcoal/55">Reason for leaving</dt><dd className="text-charcoal">{person.exitReason}</dd></div>}
        {person.doNotRehire && <div><dt className="font-semibold text-[#9F1D1D]">Do not rehire</dt><dd className="text-charcoal">{person.doNotRehireReason}</dd></div>}
        {person.pastSpells?.map((spell, index) => (
          <div key={`${spell.joiningDate}-${index}`}><dt className="text-charcoal/55">Earlier spell{spell.code ? ` (${spell.code})` : ''}</dt><dd className="text-charcoal">{formatDay(spell.joiningDate) || '?'} to {formatDay(spell.exitDate) || '?'}{spell.exitReason ? ` · ${spell.exitReason}` : ''}</dd></div>
        ))}
      </dl>
    </Panel>
  );
}
