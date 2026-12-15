import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, CheckCircle2, FileText, Pencil, Plus, UserPlus } from 'lucide-react';
import api from '../../../api/axios.js';
import Badge from '../../../components/ui/Badge.jsx';
import Button from '../../../components/ui/Button.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { formatDay, formatMoney, todayDay } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import { errorText } from '../../useHr.js';
import JourneyBar from '../../components/JourneyBar.jsx';
import { DataTable, Empty, Field, Loading, Notice, PageHeader, Panel, Tabs, inputClass } from '../../components/HrUi.jsx';
import { DecisionBadge, ScoreChip } from './ivShared.jsx';
import { CandidateSteps } from '../intake/HiringSteps.jsx';

const OFFER_TONE = { Draft: 'default', Sent: 'teal', Negotiating: 'amber', Accepted: 'green', Declined: 'danger', Withdrawn: 'inactive' };
const candidatePath = (id) => `${HR_PAGES.candidates}/${id}`;

// What the next step of an offer is called on its button.
const NEXT_LABEL = { Draft: 'Mark as sent', Sent: 'Record the answer', Negotiating: 'Record the answer', Accepted: 'Joined or not?' };
const nextLabel = (offer) => (offer.status === 'Accepted' && offer.employeeId ? '' : NEXT_LABEL[offer.status] || '');

// Create an offer, or change its details. Its status (sent, accepted, declined...) moves by the Next step button.
function OfferForm({ data, offer = null, candidateId = '', onClose, onSaved }) {
  const editing = Boolean(offer);
  const first = data.candidates.find((c) => c.id === candidateId);
  const [form, setForm] = useState(editing
    ? { role: offer.role, ctc: offer.ctc, joiningDate: offer.joiningDate, offerDate: offer.offerDate, referencesChecked: offer.referencesChecked, notes: offer.notes }
    : { candidate: candidateId, role: first?.role || first?.roleFamilyName || '', ctc: first?.expectedSalary || '', joiningDate: '', offerDate: todayDay(), status: 'Draft', referencesChecked: 'No', notes: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const locked = editing && Boolean(offer.employeeId);
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const pick = (id) => {
    const c = data.candidates.find((x) => x.id === id);
    setForm((prev) => ({ ...prev, candidate: id, role: c ? (c.role || c.roleFamilyName) : prev.role, ctc: c?.expectedSalary || prev.ctc }));
  };
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const body = locked ? { notes: form.notes } : form;
      const { data: res } = editing ? await api.patch(`/hr/interviews/offers/${offer.id}`, body) : await api.post('/hr/interviews/offers', body);
      onSaved(res.offer, editing);
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  const candidate = editing ? null : data.candidates.find((c) => c.id === form.candidate);
  return (
    <Modal open onClose={() => !busy && onClose()} title={editing ? `Offer: ${offer.candidateName}` : 'Create offer'} className="max-w-lg">
      <form onSubmit={submit} className="space-y-3.5">
        {locked && <Notice>The employee has been created from this offer, so only the notes can change.</Notice>}
        {!editing && (
          <Field label="Candidate" required hint={candidate ? `Stage ${candidate.stage} · expects ${candidate.expectedSalary ? formatMoney(candidate.expectedSalary) : 'not noted'}` : undefined}>
            <select className={inputClass} required value={form.candidate} onChange={(event) => pick(event.target.value)}>
              <option value="">Choose a candidate</option>
              {data.candidates.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.role || c.roleFamilyName} · {c.stage}</option>)}
            </select>
          </Field>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Role" required><input className={inputClass} required maxLength={80} disabled={locked} value={form.role} onChange={set('role')} /></Field>
          <Field label="CTC ₹ per month" required><input className={inputClass} type="number" min={1} required disabled={locked} value={form.ctc} onChange={set('ctc')} /></Field>
          <Field label="Offer date"><input className={inputClass} type="date" disabled={locked} value={form.offerDate} onChange={set('offerDate')} /></Field>
          <Field label="Joining date" hint="Needed before Accepted."><input className={inputClass} type="date" disabled={locked} value={form.joiningDate} onChange={set('joiningDate')} /></Field>
          <Field label="References checked">
            <select className={inputClass} disabled={locked} value={form.referencesChecked} onChange={set('referencesChecked')}>{data.references.map((s) => <option key={s} value={s}>{s}</option>)}</select>
          </Field>
        </div>
        {!editing && (
          <label className="flex items-start gap-2.5 rounded-xl border border-[#E8DFCB] bg-offwhite-100/60 p-3 text-[13px]">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-teal-700" checked={form.status === 'Sent'} onChange={(event) => setForm((prev) => ({ ...prev, status: event.target.checked ? 'Sent' : 'Draft' }))} />
            <span><b className="text-charcoal">Already sent to the candidate</b><span className="block text-charcoal/60">Leave it off to write the offer now and mark it sent later.</span></span>
          </label>
        )}
        {editing && !locked && <p className="text-xs text-charcoal/55">Status: <b>{offer.status}</b>. It changes with the Next step button of the offer (sent, accepted, declined, withdrawn), not here.</p>}
        <Field label="Notes"><textarea className={`${inputClass} min-h-[60px]`} maxLength={1000} value={form.notes} onChange={set('notes')} /></Field>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-2 border-t border-cardline pt-4">
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Saving...' : editing ? 'Save' : 'Create offer'}</Button>
        </div>
      </form>
    </Modal>
  );
}

// "Create employee and start TRP": the HR record, and for the HR Admin / Super Admin optionally the login.
function HireForm({ data, offer, onClose, onDone }) {
  const login = offer.login;
  const [form, setForm] = useState({ joiningDate: offer.joiningDate || todayDay(), department: offer.department || '', designation: offer.role, createLogin: false, email: offer.candidate?.email || '', password: '', overFill: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [full, setFull] = useState(false); // the manpower request is already full
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const departments = [...new Set([...(data.departments || []), form.department].filter(Boolean))];
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const { data: res } = await api.post(`/hr/interviews/offers/${offer.id}/hire`, form);
      onDone(res);
    } catch (err) { setError(errorText(err)); if (err.response?.data?.full) setFull(true); setBusy(false); }
  };
  return (
    <Modal open onClose={() => !busy && onClose()} title={`Create employee: ${offer.candidateName}`} className="max-w-lg">
      <form onSubmit={submit} className="space-y-3.5">
        <p className="text-[13px] leading-relaxed text-charcoal/70">{offer.candidateName} becomes an employee on probation, with the TRP (Training and Review Period) started. The pay is split from the CTC of {formatMoney(offer.ctc)}: basic 60%, HRA 25%, the rest allowance. The candidate is marked Joined and the manpower request counted.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Joining date" required><input className={inputClass} type="date" required value={form.joiningDate} onChange={set('joiningDate')} /></Field>
          <Field label="Department" required>
            <select className={inputClass} required value={form.department} onChange={set('department')}>
              <option value="">Choose a department</option>
              {departments.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </Field>
          <Field label="Designation" className="sm:col-span-2"><input className={inputClass} maxLength={80} value={form.designation} onChange={set('designation')} /></Field>
        </div>
        {data.canCreateLogin && login && (
          <div className="space-y-3 rounded-xl border border-[#E8DFCB] bg-offwhite-100/60 p-3.5">
            <label className="flex items-start gap-2.5 text-[13px]">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-teal-700" checked={form.createLogin} onChange={(event) => setForm((prev) => ({ ...prev, createLogin: event.target.checked }))} />
              <span><b className="text-charcoal">Also create their login</b><span className="block text-charcoal/60">A {login.label} login in {login.system === 'hr' ? 'the HR system' : 'Operation'}. They can sign in from the joining date. It is managed later in {login.system === 'hr' ? 'Roles & Access' : 'Operation > Team Members'}.</span></span>
            </label>
            {form.createLogin && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Login email" required><input className={inputClass} type="email" required maxLength={120} value={form.email} onChange={set('email')} autoComplete="off" /></Field>
                <Field label="Temporary password" required hint="At least 6 characters."><input className={inputClass} type="text" required minLength={6} value={form.password} onChange={set('password')} autoComplete="new-password" /></Field>
              </div>
            )}
          </div>
        )}
        {data.canCreateLogin && !login && <p className="text-xs text-charcoal/55">This job has no login in any system.</p>}
        {full && data.canCreateLogin && <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" className="h-4 w-4 accent-teal-700" checked={form.overFill} onChange={(e) => setForm((prev) => ({ ...prev, overFill: e.target.checked }))} />Hire anyway (one more than the request asked for)</label>}
        {login && !form.createLogin && <p className="rounded-lg bg-[#EFF4F0] px-3 py-2 text-[12.5px] text-charcoal/80">Their {login.label} login: a request goes to <b>{login.system === 'hr' ? 'HR > Roles & Access' : 'Operation > Team Members'}</b>, where the {login.system === 'hr' ? 'HR Admin' : 'Admin'} creates it. Until then they already show in Attendance and Employees 360° (on probation, without a login).</p>}
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-2 border-t border-cardline pt-4">
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" disabled={busy}><UserPlus size={14} />{busy ? 'Creating...' : 'Create employee and start TRP'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function FinalTab({ data, openCreate }) {
  const cell = (r) => (r ? <span className="flex flex-wrap items-center gap-1"><ScoreChip pct={r.pct} rules={data.rules} /><DecisionBadge decision={r.decision} /></span> : <span className="text-charcoal/35">—</span>);
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]">
      <DataTable
        rows={data.finalDecisions}
        empty="No candidate in Round 2, the final round or at the offer yet."
        columns={[
          { key: 'name', label: 'Candidate', render: (c) => <span><Link to={candidatePath(c.id)} className="font-bold text-charcoal hover:text-teal-800">{c.name}</Link><span className="block text-xs text-charcoal/55">{c.role || c.roleFamilyName}</span></span> },
          { key: 'stage', label: 'Stage', render: (c) => <Badge tone="teal">{c.stage}</Badge> },
          { key: 'r1', label: 'Round 1', render: (c) => cell(c.rounds['Round 1 (HR)']) },
          { key: 'r2', label: 'Round 2', render: (c) => cell(c.rounds['Round 2 (Role)']) },
          { key: 'fin', label: 'Final', render: (c) => cell(c.rounds['Final round']) },
          { key: 'exp', label: 'Expects', align: 'right', render: (c) => (c.expectedSalary ? formatMoney(c.expectedSalary) : '—') },
          { key: 'ref', label: 'References', render: (c) => c.offer?.referencesChecked || '—' },
          { key: 'offer', label: 'Offer', render: (c) => (c.offer ? <Badge tone={OFFER_TONE[c.offer.status]}>{c.offer.status}</Badge> : <Button size="sm" variant={c.stage === 'Offer' ? 'orange' : 'outline'} onClick={() => openCreate(c.id)}>Create offer</Button>) },
        ]}
      />
      <Panel title="Before an offer">
        <ul className="space-y-2 text-[13px] leading-relaxed text-charcoal/75">
          {['Every round is Advance, or each Hold was cleared.', 'Two references checked, and the last employer confirms the dates and the exit.', 'The salary is inside the approved range and agreed.', 'The candidate confirmed the TRP dates and agreed to the policies.'].map((line) => (
            <li key={line} className="flex gap-2"><CheckCircle2 size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-teal-700" />{line}</li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

function OffersTab({ data, openCreate, openEdit, openStep }) {
  return (
    <div className="space-y-3">
      <div className="flex justify-end"><Button onClick={() => openCreate('')}><Plus size={14} />Create offer</Button></div>
      <DataTable
        rows={data.offers}
        empty="No offers yet."
        onRowClick={openEdit}
        columns={[
          { key: 'candidateName', label: 'Candidate', render: (o) => <b>{o.candidateName}</b> },
          { key: 'role', label: 'Role' },
          { key: 'ctc', label: 'CTC / month', align: 'right', render: (o) => formatMoney(o.ctc) },
          { key: 'joiningDate', label: 'Joining', render: (o) => formatDay(o.joiningDate) || '—' },
          { key: 'offerDate', label: 'Offer date', render: (o) => formatDay(o.offerDate) || '—' },
          { key: 'status', label: 'Status', render: (o) => <Badge tone={OFFER_TONE[o.status]}>{o.status}</Badge> },
          { key: 'referencesChecked', label: 'References' },
          { key: 'notes', label: 'Notes', render: (o) => <span className="line-clamp-2 max-w-[14rem] text-charcoal/70">{o.notes}</span> },
          { key: 'next', label: 'Next step', render: (o) => (nextLabel(o) ? <Button size="sm" variant={o.status === 'Draft' ? 'outline' : 'orange'} onClick={(event) => { event.stopPropagation(); openStep(o); }}>{nextLabel(o)}<ArrowRight size={13} /></Button> : <span className="text-xs text-charcoal/45">{o.employeeId ? 'Employee created' : 'Closed'}</span>) },
          { key: 'edit', label: '', render: () => <Pencil size={13} aria-label="Change the offer's details" className="text-charcoal/40" /> },
        ]}
      />
    </div>
  );
}

function JoiningTab({ data, openHire, openStep }) {
  return (
    <Panel title="Accepted offers: convert to employees" hint="The employee starts on probation with the TRP; Onboarding & TRP picks them up.">
      {data.joining.length === 0 && <Empty>No accepted offer. When a candidate accepts, record it with the offer's Next step button.</Empty>}
      <ul className="-my-1 divide-y divide-[#F0E8D8]">
        {data.joining.map((o) => (
          <li key={o.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <Link to={candidatePath(o.candidateId)} className="text-sm font-bold text-charcoal hover:text-teal-800">{o.candidateName}</Link>
              <p className="text-xs text-charcoal/60">{o.role} · joins {formatDay(o.joiningDate) || 'date not set'} · {formatMoney(o.ctc)} a month</p>
            </div>
            {o.employee
              ? <span className="flex flex-wrap items-center gap-2"><Badge tone="green">Employee created{o.employee.code ? ` · ${o.employee.code}` : ''}</Badge>{o.employee.loginWaitsAt && <Badge tone="amber">Login asked: {o.employee.loginWaitsAt}</Badge>}<Link to={`${HR_PAGES.employees}/${o.employee.id}`} className="text-xs font-bold text-sage hover:text-charcoal">Open profile</Link></span>
              : <span className="flex flex-wrap gap-2"><Button variant="orange" size="sm" onClick={() => openHire(o)}><UserPlus size={13} />Joined: create employee and start TRP</Button><Button variant="outline" size="sm" onClick={() => openStep(o)}>Did not join / change date</Button></span>}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

const TABS = [['final', 'Final decisions'], ['offers', 'Offers'], ['joining', 'Joining'], ['letters', 'Letters']];

// Final Round & Offers (sample: hroffer): who is ready for an offer, the offers, and turning an accepted offer into an
// employee (and their login).
export default function Offers() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(([key]) => key === params.get('tab')) ? params.get('tab') : (params.get('candidate') ? 'offers' : 'final');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState(null); // { candidateId } | { offer }
  const [hire, setHire] = useState(null);
  const [step, setStep] = useState(null); // the offer whose next step is open

  const load = useCallback(() => api.get('/hr/interviews/offers', { skipCache: true })
    .then(({ data: body }) => setData(body))
    .catch((err) => setError(errorText(err, 'Offers could not be loaded. Check the connection and reload.'))), []);
  useEffect(() => { load(); }, [load]);

  // ?candidate=ID&new=1 (from a candidate) opens "Create offer" for them; ?candidate=ID&hire=1 opens "Create employee"
  // for their accepted offer; ?candidate=ID alone opens their offer's next step.
  useEffect(() => {
    if (!data) return;
    const candidate = params.get('candidate');
    if (!candidate) return;
    const existing = data.offers.find((o) => o.candidateId === candidate);
    const next = new URLSearchParams(params); next.delete('candidate'); next.delete('new'); next.delete('hire'); next.set('tab', 'offers');
    if (params.get('hire') === '1' && existing?.status === 'Accepted' && !existing.employeeId) { setHire(existing); next.set('tab', 'joining'); }
    else if (params.get('new') === '1' && !(existing && ['Draft', 'Sent', 'Negotiating'].includes(existing.status))) setForm({ candidateId: candidate });
    else if (existing) setStep(existing);
    setParams(next, { replace: true });
  }, [data, params]); // eslint-disable-line react-hooks/exhaustive-deps

  const setTab = (key) => { const next = new URLSearchParams(params); next.set('tab', key); setParams(next, { replace: true }); };
  if (error && !data) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading>Loading offers...</Loading>;
  const toConvert = data.joining.filter((o) => !o.employee).length;
  const open = data.offers.filter((o) => ['Draft', 'Sent', 'Negotiating'].includes(o.status)).length;

  return (
    <div className="space-y-5">
      <JourneyBar kind="hire" current="offers" />
      <PageHeader title="Final Round & Offers" icon={FileText} actions={<Button onClick={() => setForm({ candidateId: '' })}><Plus size={15} />Create offer</Button>}>
        Who is ready for an offer, the offers made, and turning an accepted offer into an employee.
      </PageHeader>
      {notice && <Notice tone="good">{notice}</Notice>}
      <Tabs value={tab} onChange={setTab} tabs={TABS.map(([key, label]) => ({ key, label, count: key === 'final' ? data.finalDecisions.length : key === 'offers' ? open : key === 'joining' ? toConvert : 0, alert: key === 'joining' && toConvert > 0 }))} />

      {tab === 'final' && <FinalTab data={data} openCreate={(candidateId) => setForm({ candidateId })} />}
      {tab === 'offers' && <OffersTab data={data} openCreate={(candidateId) => setForm({ candidateId })} openEdit={(offer) => setForm({ offer })} openStep={setStep} />}
      {tab === 'joining' && <JoiningTab data={data} openHire={setHire} openStep={setStep} />}
      {tab === 'letters' && (
        <Panel title="Letters">
          <p className="text-[13.5px] leading-relaxed text-charcoal/75">Offer, appointment and interview letters live in Letters &amp; Templates, filled in from the candidate's and the offer's details.</p>
          <Link to={HR_PAGES.letters} className="mt-3 inline-block"><Button variant="outline"><FileText size={14} />Open Letters &amp; Templates</Button></Link>
        </Panel>
      )}

      {form && (
        <OfferForm data={data} offer={form.offer || null} candidateId={form.candidateId || ''} onClose={() => setForm(null)}
          onSaved={(offer, edited) => { setForm(null); setNotice(edited ? `Offer saved: ${offer.candidateName}, ${offer.status}.` : `Offer created for ${offer.candidateName}. They are now at the Offer stage.`); load(); }} />
      )}
      {step && (
        <Modal open onClose={() => setStep(null)} title={`${step.candidateName}: what next?`} className="max-w-2xl">
          <CandidateSteps id={step.candidateId} onChanged={() => { load(); }}
            onHire={(offerId) => { const offer = data.offers.find((o) => o.id === offerId) || step; setStep(null); setHire(offer); }} />
          <div className="mt-4 flex justify-between gap-2 border-t border-cardline pt-4">
            <Link to={candidatePath(step.candidateId)}><Button variant="ghost">Open {step.candidateName}</Button></Link>
            <Button variant="outline" onClick={() => setStep(null)}>Close</Button>
          </div>
        </Modal>
      )}
      {hire && (
        <HireForm data={data} offer={hire} onClose={() => setHire(null)}
          onDone={(res) => {
            setHire(null);
            const loginText = res.login ? (res.login.created ? ` Their ${res.login.roleLabel} login (${res.login.email}) is ready.` : ` The login was not created: ${res.login.message}`) : '';
            const askedText = res.loginRequested ? ` A request for their ${res.loginRequested.roleLabel} login is now on ${res.loginRequested.where}.` : '';
            setNotice(`${res.employee.name} is an employee (${res.employee.code}) on probation, with the TRP started.${loginText}${askedText}`);
            load();
            if (!res.login || res.login.created) navigate(`${HR_PAGES.employees}/${res.employee.id}`);
          }} />
      )}
    </div>
  );
}
