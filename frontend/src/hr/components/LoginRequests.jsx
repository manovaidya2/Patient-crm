import { useCallback, useEffect, useState } from 'react';
import { KeyRound, UserPlus } from 'lucide-react';
import api from '../../api/axios.js';
import Button from '../../components/ui/Button.jsx';
import Modal from '../../components/ui/Modal.jsx';
import { errorText } from '../useHr.js';
import { formatDay } from '../constants.js';
import { Field, Notice, inputClass } from './HrUi.jsx';

// Login requests from HR, shown where a system's logins are made (Operation > Team Members, HR > Roles & Access,
// Sales > Team & Access):
// people HR hired who have no login yet. Creating the login here joins it to the person's HR record, so they are one
// person in HR (Attendance, Employees 360°). Shows nothing when no request is waiting.
//   system: 'operation' | 'hr' | 'sales'.  onCreated(): a login was made (the page reads its list again).
export default function LoginRequests({ system = 'operation', onCreated, className = '' }) {
  const [data, setData] = useState(null); // { requests, roles }
  const [open, setOpen] = useState(null); // { request, mode: 'create' | 'dismiss' }
  const [form, setForm] = useState({ email: '', password: '', role: '', phone: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [existing, setExisting] = useState(null); // a login with that email that can be joined
  const [notice, setNotice] = useState('');

  const load = useCallback(() => api.get('/hr/login-requests', { params: { system }, skipCache: true })
    .then(({ data: body }) => setData(body))
    .catch(() => setData((prev) => prev || { requests: [], roles: [] })), [system]);
  useEffect(() => {
    load();
    // No live line to this page: look again every minute and when the window is opened again.
    const timer = window.setInterval(load, 60000);
    window.addEventListener('focus', load);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', load); };
  }, [load]);

  const start = (request, mode) => { setOpen({ request, mode }); setForm({ email: request.email || '', password: '', role: request.role, phone: request.phone || '', note: '' }); setError(''); setExisting(null); };
  const set = (key) => (event) => { setForm((prev) => ({ ...prev, [key]: event.target.value })); if (key === 'email') setExisting(null); };
  const finish = (message) => { setOpen(null); setBusy(false); setNotice(message); load(); onCreated?.(); };
  const send = async (body, message) => {
    setBusy(true); setError('');
    try {
      await api.post(`/hr/login-requests/${open.request.id}/${open.mode === 'dismiss' ? 'dismiss' : 'create'}`, body);
      finish(message);
    } catch (err) { setError(errorText(err)); setExisting(err.response?.data?.existing || null); setBusy(false); }
  };
  const submit = (event) => {
    event.preventDefault();
    const { request } = open;
    if (open.mode === 'dismiss') return send({ note: form.note }, `Closed: ${request.name} works without a login.`);
    return send({ email: form.email, password: form.password, role: form.role, phone: form.phone }, `Login created for ${request.name}. They now show in HR (Attendance, Employees 360°) with this login.`);
  };

  const requests = data?.requests || [];
  if (!requests.length && !notice) return null;
  const roles = data?.roles || [];
  return (
    <section className={`${className} rounded-[14px] border border-[#D9B66F] bg-[#FBF3E2] p-4 sm:p-5`} aria-label="Login requests from HR">
      {notice && <div className="mb-3"><Notice tone="good">{notice}</Notice></div>}
      {requests.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <KeyRound size={18} aria-hidden="true" className="shrink-0 text-[#7C5B2E]" />
            <h2 className="font-display text-[16px] font-bold text-charcoal">Login requests from HR</h2>
            <span className="rounded-full bg-[#F97316] px-2 py-0.5 text-[11px] font-bold text-white">{requests.length}</span>
          </div>
          <p className="mt-1 text-[13px] text-charcoal/70">HR has hired these people and they have no login yet. Create it here: it is joined to their HR record, and they show in Attendance and Employees 360° with it.</p>
          <ul className="mt-3 space-y-2">
            {requests.map((r) => (
              <li key={r.id} className="flex flex-col gap-3 rounded-xl border border-[#E8DFCB] bg-white p-3.5 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-charcoal">{r.name}{r.code ? <span className="ml-2 text-xs font-semibold text-charcoal/50">{r.code}</span> : null}</p>
                  <p className="text-[13px] text-charcoal/70">{[r.designation || r.roleFamilyName, r.department, r.joiningDate && `joining ${formatDay(r.joiningDate)}`, r.status === 'probation' && 'on probation'].filter(Boolean).join(' · ')}</p>
                  <p className="text-xs text-charcoal/55">Needs a <b className="text-charcoal/80">{r.roleLabel}</b> login{r.askedByName ? ` · asked by ${r.askedByName}` : ''}{r.phone ? ` · ${r.phone}` : ''}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="ghost" onClick={() => start(r, 'dismiss')}>No login needed</Button>
                  <Button size="sm" variant="orange" onClick={() => start(r, 'create')}><UserPlus size={13} />Create login</Button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <Modal open={Boolean(open)} onClose={() => !busy && setOpen(null)} title={open ? `${open.mode === 'dismiss' ? 'No login needed' : 'Create login'}: ${open.request.name}` : ''}>
        {open && (
          <form onSubmit={submit} className="space-y-3.5">
            {open.mode === 'dismiss' ? (
              <>
                <p className="text-[13px] text-charcoal/70">{open.request.name} stays an employee in HR, without a login. The request leaves this list.</p>
                <Field label="Why" required><input className={inputClass} required minLength={3} maxLength={200} value={form.note} onChange={set('note')} placeholder="e.g. Works on the floor, does not use the CRM" /></Field>
              </>
            ) : (
              <>
                <p className="text-[13px] text-charcoal/70">{[open.request.designation || open.request.roleFamilyName, open.request.department].filter(Boolean).join(' · ')}. They sign in with this email and the temporary password, then change it.</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Role of the login" required className="sm:col-span-2">
                    <select className={inputClass} required value={form.role} onChange={set('role')}>{roles.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}</select>
                  </Field>
                  <Field label="Login email" required><input className={inputClass} type="email" required maxLength={120} value={form.email} onChange={set('email')} autoComplete="off" /></Field>
                  <Field label="Phone"><input className={inputClass} type="tel" maxLength={15} value={form.phone} onChange={set('phone')} /></Field>
                  <Field label="Temporary password" required hint="At least 6 characters." className="sm:col-span-2"><input className={inputClass} type="text" required minLength={6} value={form.password} onChange={set('password')} autoComplete="new-password" /></Field>
                </div>
              </>
            )}
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex flex-wrap justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => setOpen(null)} disabled={busy}>Cancel</Button>
              {existing && <Button variant="outline" disabled={busy} onClick={() => send({ linkUser: existing.id }, `${existing.name}'s login is joined to ${open.request.name}.`)}>Join that login</Button>}
              <Button type="submit" variant={open.mode === 'dismiss' ? 'outline' : 'primary'} disabled={busy}>{busy ? 'Saving...' : open.mode === 'dismiss' ? 'No login needed' : 'Create login'}</Button>
            </div>
          </form>
        )}
      </Modal>
    </section>
  );
}
