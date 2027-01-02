import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Check, ChevronRight, CircleDashed, History, KeyRound, Link2, Mail, Pencil, Phone, UserRoundCheck, UserRoundX } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { EMPLOYMENT_TYPES, GENDERS, HR_HOME, WEEKDAYS, addMinutes, formatClock, formatDay, formatStamp } from '../../constants.js';
import { errorText } from '../../useHr.js';
import usePeople from '../../usePeople.js';
import EmployeeForm from '../../components/EmployeeForm.jsx';
import { ActionBar, DocumentsPanel, EmployeeJourney, LeavingPanel, LifecycleActions, ModuleSections, PayPanel } from './Employee360Parts.jsx';
import { roleFamilyName } from '../../constants.js';
import { Avatar, Detail, Field, Loading, Notice, Panel, Progress, StatusPill, SystemChip, inputClass } from '../../components/HrUi.jsx';
import DeleteRecord from '../../components/DeleteRecord.jsx';

const CHECKS = ['Department', 'Designation', 'Phone', 'Joining date', 'Date of birth', 'Address', 'Emergency contact'];
const yearsSince = (day) => {
  if (!day) return '';
  const months = Math.floor((Date.now() - new Date(`${day}T00:00:00`).getTime()) / (30.44 * 86400000));
  if (months < 0) return '';
  return months < 12 ? `${months} month${months === 1 ? '' : 's'}` : `${Math.floor(months / 12)} yr ${months % 12} mo`;
};

function ReportsTo({ id }) {
  const { everyone } = usePeople();
  const senior = everyone.find((p) => p.profileId === id);
  return senior ? <Link to={`${HR_HOME}/employees/${senior.id}`} className="font-semibold text-teal-700 hover:underline">{senior.name}</Link> : 'Chosen';
}

// One person, everything HR keeps about them, and every change made to it.
export default function EmployeeProfile() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(false);
  const [aside, setAside] = useState(null); // { reason } while asking why a login is not an employee
  const [busy, setBusy] = useState(false);
  const [asideError, setAsideError] = useState('');

  const load = useCallback(() => {
    setError('');
    return api.get(`/hr/employees/${id}`, { skipCache: true })
      .then(({ data: body }) => setData(body))
      .catch((err) => setError(errorText(err, 'This person could not be loaded. Check the connection and reload.')));
  }, [id]);
  useEffect(() => { setData(null); setNotice(''); load(); }, [load]);

  const saved = (body, message) => { setData((prev) => ({ ...prev, person: body.person, history: body.history || prev.history })); setNotice(message); };
  const setExcluded = async (excluded, reason = '') => {
    setBusy(true); setAsideError('');
    try {
      const { data: body } = await api.patch(`/hr/employees/${id}`, { excluded, excludedReason: reason });
      saved(body, excluded ? `${body.person.name} is no longer counted as an employee.` : `${body.person.name} is counted as an employee again.`);
      setAside(null);
    } catch (err) { (excluded ? setAsideError : setError)(errorText(err)); } finally { setBusy(false); }
  };

  if (error && !data) return <Notice tone="error" action={<Link to={`${HR_HOME}/employees`}><Button size="sm" variant="outline">Back to Employees</Button></Link>}>{error}</Notice>;
  if (!data) return <Loading>Loading the profile...</Loading>;
  const { person, history, can, office } = data;
  const missing = new Set(person.completeness.missing);
  const tenure = person.status !== 'exited' ? yearsSince(person.joiningDate) : '';

  return (
    <div className="space-y-5">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-[13px] text-charcoal/55">
        <Link to={`${HR_HOME}/employees`} className="font-semibold text-sage hover:text-charcoal">Employees</Link>
        <ChevronRight size={14} aria-hidden="true" /><span className="truncate text-charcoal/75">{person.name}</span>
      </nav>

      {notice && <Notice tone="good">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {person.excluded && (
        <Notice tone="warn" action={can.setAside && <Button size="sm" variant="outline" disabled={busy} onClick={() => setExcluded(false)}><UserRoundCheck size={14} />Count as employee</Button>}>
          Not counted as an employee: {person.excludedReason}. Hidden from the lists and the numbers.
        </Notice>
      )}
      {person.loginOffButWorking && <Notice tone="warn">This person's login is switched off in {person.systemName}, but HR still shows them as {person.status === 'notice' ? 'on notice' : 'working'}. If they have left, set the status to Exited with the last working day.</Notice>}
      {person.loginRemoved && <Notice tone="warn">The login this record was made for has been removed from its system. The HR record is kept.</Notice>}

      <section className="rounded-[14px] border border-[#E8DFCB] bg-white p-4 shadow-card sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-4">
            <Avatar name={person.name} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-2xl font-extrabold tracking-tight text-charcoal">{person.name}</h1>
                {person.code && <span className="rounded-md bg-teal-950 px-2 py-0.5 text-[11px] font-bold tracking-wide text-offwhite-100">{person.code}</span>}
              </div>
              <p className="mt-0.5 text-sm text-charcoal/70">{[person.designation, person.department].filter(Boolean).join(' · ') || 'No designation yet'}</p>
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <StatusPill status={person.status} />
                <SystemChip name={person.systemName} />
                {person.hasLogin ? <Badge tone={person.loginActive ? 'teal' : 'danger'}><KeyRound size={11} aria-hidden="true" />{person.loginActive ? 'Login on' : 'Login off'}</Badge> : <Badge tone="default">No login</Badge>}
                {tenure && <span className="text-xs text-charcoal/55">with us {tenure}</span>}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 lg:justify-end">
            {can.editEmployees && <Button onClick={() => { setNotice(''); setEditing(true); }}><Pencil size={14} />Edit details</Button>}
            {can.setAside && person.hasLogin && !person.excluded && <Button variant="outline" onClick={() => { setAsideError(''); setAside({ reason: '' }); }}><UserRoundX size={14} />Not an employee</Button>}
            {!person.hasLogin && <DeleteRecord kind="employee" id={person.id} name={person.name} label="Delete employee" size="md" onDeleted={() => navigate(`${HR_HOME}/employees`)} />}
          </div>
        </div>
        {!person.excluded && <div className="mt-4 flex flex-wrap items-center justify-between gap-2"><ActionBar person={person} /><LifecycleActions person={person} isAdmin={can.setAside} onSaved={(next, message) => { setData((prev) => ({ ...prev, person: next })); setNotice(message); }} /></div>}
        <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 border-t border-[#F0E8D8] pt-4 text-sm text-charcoal/75">
          <span className="flex items-center gap-2"><Mail size={14} aria-hidden="true" className="text-charcoal/40" />{person.email || <span className="text-charcoal/40">No email</span>}</span>
          <span className="flex items-center gap-2"><Phone size={14} aria-hidden="true" className="text-charcoal/40" />{person.phone || <span className="text-charcoal/40">No phone</span>}</span>
        </div>
      </section>

      <EmployeeJourney person={person} />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <Panel title="Job">
            <dl className="grid gap-4 sm:grid-cols-3">
              <Detail label="Department">{person.department}</Detail>
              <Detail label="Designation">{person.designation}</Detail>
              <Detail label="Employment type">{EMPLOYMENT_TYPES[person.employmentType]}</Detail>
              <Detail label="Role family">{roleFamilyName(person.roleFamily)}</Detail>
              <Detail label="Reports to">{person.reportsTo ? <ReportsTo id={person.reportsTo} /> : ''}</Detail>
              <Detail label="Joining date">{formatDay(person.joiningDate)}</Detail>
              <Detail label="Confirmation date">{formatDay(person.confirmationDate) || (person.probationEnds ? `Probation ends ${formatDay(person.probationEnds)}` : '')}</Detail>
              {(person.exitDate || person.status === 'exited') && <Detail label="Last working day">{formatDay(person.exitDate)}</Detail>}
            </dl>
          </Panel>

          <Panel title="Timing" hint="The start and end time this person marks from their own panel is checked against this.">
            <dl className="grid gap-4 sm:grid-cols-3">
              <Detail label="Working hours">{`${formatClock(person.shiftStart)} to ${formatClock(person.shiftEnd)}${person.ownShift ? '' : ' (office)'}`}</Detail>
              <Detail label="Weekly off">{`${WEEKDAYS[person.weeklyOff]}${person.ownWeeklyOff ? '' : ' (office)'}`}</Detail>
              <Detail label="On time until">{`${formatClock(addMinutes(person.shiftStart, office.graceMinutes))} (${office.graceMinutes} min grace)`}</Detail>
            </dl>
          </Panel>

          <Panel title="Personal">
            <dl className="grid gap-4 sm:grid-cols-3">
              <Detail label="Date of birth">{formatDay(person.dob)}</Detail>
              <Detail label="Gender">{GENDERS[person.gender]}</Detail>
              <Detail label="Blood group">{person.bloodGroup}</Detail>
              <div className="sm:col-span-3"><Detail label="Address">{person.address && <span className="whitespace-pre-line">{person.address}</span>}</Detail></div>
            </dl>
          </Panel>

          <Panel title="Emergency contact">
            <dl className="grid gap-4 sm:grid-cols-3">
              <Detail label="Name">{person.emergency.name}</Detail>
              <Detail label="Relation">{person.emergency.relation}</Detail>
              <Detail label="Phone">{person.emergency.phone}</Detail>
            </dl>
          </Panel>

          <LeavingPanel person={person} />
          <PayPanel person={person} />
          <DocumentsPanel person={person} onSaved={(next) => setData((prev) => ({ ...prev, person: next }))} />

          {person.notes && <Panel title="Notes"><p className="whitespace-pre-line text-sm leading-relaxed text-charcoal">{person.notes}</p></Panel>}
        </div>

        <div className="space-y-5">
          <Panel title="Profile" hint={person.completeness.percent >= 100 ? 'Everything HR needs is filled.' : 'Fill what is missing with Edit details.'}>
            <Progress percent={person.completeness.percent} />
            <ul className="mt-3.5 space-y-1.5">
              {CHECKS.map((label) => (
                <li key={label} className={`flex items-center gap-2 text-[13px] ${missing.has(label) ? 'text-charcoal/55' : 'text-charcoal'}`}>
                  {missing.has(label) ? <CircleDashed size={14} aria-hidden="true" className="shrink-0 text-[#C2410C]" /> : <Check size={14} aria-hidden="true" className="shrink-0 text-[#2F7D55]" />}
                  {label}{missing.has(label) && <span className="sr-only"> (missing)</span>}
                </li>
              ))}
            </ul>
          </Panel>

          <Panel title="Where this person comes from">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#E9EFE9] text-teal-700"><Link2 size={16} aria-hidden="true" /></span>
              {person.hasLogin ? (
                <p className="text-[13px] leading-relaxed text-charcoal/75"><strong className="text-charcoal">{person.systemName}</strong> login, role {person.roleLabel}{person.loginSince ? `, made on ${formatDay(person.loginSince)}` : ''}. Name, login email and role are changed in {person.managedAt}; HR adds the rest here.</p>
              ) : (
                <p className="text-[13px] leading-relaxed text-charcoal/75">Added by HR. Works in <strong className="text-charcoal">{person.systemName}</strong> without a login, so HR keeps every detail here.</p>
              )}
            </div>
          </Panel>

          <Panel title="Changes" hint="Who changed what, newest first.">
            {history.length === 0 && <p className="text-[13px] text-charcoal/55">HR has not saved anything for this person yet.</p>}
            <ol className="space-y-3">
              {history.map((entry, index) => (
                <li key={`${entry.at}-${index}`} className="flex gap-2.5">
                  <History size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-charcoal/35" />
                  <span className="min-w-0 text-[13px] leading-snug">
                    <span className="block text-charcoal">{entry.changes.join(', ')}</span>
                    <span className="block text-xs text-charcoal/50">{entry.byName || 'Unknown'} · {formatStamp(entry.at)}</span>
                  </span>
                </li>
              ))}
            </ol>
          </Panel>
        </div>
      </div>

      <ModuleSections personId={person.id} />

      {editing && <EmployeeForm open person={person} systems={data.systems} departments={data.departments} office={office} onClose={() => setEditing(false)} onSaved={(body) => { saved(body, 'Saved.'); setEditing(false); }} />}

      <Modal open={Boolean(aside)} onClose={() => !busy && setAside(null)} title="Not an employee">
        {aside && (
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); setExcluded(true, aside.reason); }}>
            <p className="text-sm leading-relaxed text-charcoal/75">Use this for a login that is not staff, such as the owner's or a test login. {person.name} is then hidden from the HR lists and numbers. Nothing changes in {person.systemName}, and you can undo this any time.</p>
            <Field label="Why is this login not an employee?" required><input className={inputClass} required maxLength={200} value={aside.reason} onChange={(event) => setAside({ reason: event.target.value })} placeholder="e.g. Owner's login" autoFocus /></Field>
            {asideError && <Notice tone="error">{asideError}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => setAside(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy || !aside.reason.trim()}>{busy ? 'Saving...' : 'Mark as not an employee'}</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
