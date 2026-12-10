import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Check, Download, FileText, LogOut, MessageSquarePlus, Minus, Target, Upload } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import { formatDay, formatMoney } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import { errorText } from '../../useHr.js';
import { Detail, Notice, Panel } from '../../components/HrUi.jsx';
import { linkOf } from './HrDashboard.jsx';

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
  return (
    <nav aria-label="Employee journey" className="rounded-xl border border-[#E8DFCB] bg-white px-2.5 pb-2 pt-2.5 shadow-card">
      <p className="mb-1.5 ml-1 text-[10.5px] font-bold uppercase tracking-[0.12em] text-charcoal/45">Journey</p>
      <ol className="flex overflow-x-auto">
        {steps.map((step, index) => (
          <li key={step.label} className="flex min-w-[120px] flex-1 items-center">
            <span className={`flex min-w-0 flex-1 items-start gap-2 rounded-lg border p-2 ${step.state === 'now' ? 'border-[#D9B66F] bg-[#FBF3E2]' : 'border-transparent'}`}>
              <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-display text-xs font-bold ${step.state === 'done' ? 'bg-[#2F7D55] text-white' : step.state === 'now' ? 'bg-[#D9B66F] text-teal-950' : 'bg-[#EFE8D8] text-charcoal/45'}`}>{index + 1}</span>
              <span className="min-w-0 leading-tight"><span className="block text-[13px] font-bold text-charcoal">{step.label}</span><span className="block truncate text-[11.5px] text-charcoal/55">{step.sub}</span></span>
            </span>
            {index < steps.length - 1 && <span aria-hidden="true" className="mx-0.5 h-0.5 w-2.5 shrink-0 bg-[#E8DFCB]" />}
          </li>
        ))}
      </ol>
    </nav>
  );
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
