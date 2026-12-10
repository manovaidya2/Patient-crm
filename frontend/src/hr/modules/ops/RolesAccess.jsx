import { useEffect, useState } from 'react';
import { Crown, KeyRound, Pencil, Power, ShieldCheck, UserCog, UserPlus, UserRound } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { useAuth } from '../../../context/AuthContext.jsx';
import { HR_ROLES, HR_ROLE_LABELS, formatDay } from '../../constants.js';
import { errorText } from '../../useHr.js';
import { Avatar, Empty, Field, Loading, Notice, PageHeader, Panel, inputClass } from '../../components/HrUi.jsx';

// Who is above whom. `level` matches GET /hr/team (owner = Super Admin, admin = HR Admin, staff = HR).
const LADDER = [
  { level: 'owner', icon: Crown, name: 'Super Admin', does: 'Owns every business system. Switches HR on and off, makes the HR Admin, and can do everything inside HR.' },
  { level: 'admin', icon: UserCog, name: 'HR Admin', does: 'Runs the HR system. Makes the HR logins and sets the office rules in HR Settings.' },
  { level: 'staff', icon: UserRound, name: 'HR', does: 'Does the daily HR work: keeps every employee\'s details up to date.' },
];

function LoginForm({ form, setForm, onSubmit, onClose, busy, error, canAddAdmin, editing }) {
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {canAddAdmin && (
        <Field label="Role" hint={form.role === HR_ROLES.ADMIN ? 'Runs HR: makes HR logins and changes HR Settings.' : 'Daily HR work. Cannot make logins or change HR Settings.'}>
          <select className={inputClass} value={form.role} onChange={set('role')}>
            <option value={HR_ROLES.STAFF}>{HR_ROLE_LABELS[HR_ROLES.STAFF]}</option>
            <option value={HR_ROLES.ADMIN}>{HR_ROLE_LABELS[HR_ROLES.ADMIN]}</option>
          </select>
        </Field>
      )}
      <Field label="Full name" required><input className={inputClass} required minLength={2} maxLength={100} value={form.name} onChange={set('name')} autoFocus /></Field>
      <Field label="Login email" required hint="They sign in with this on the same login page as everyone."><input className={inputClass} type="email" required maxLength={120} value={form.email} onChange={set('email')} autoComplete="off" /></Field>
      <Field label="Phone"><input className={inputClass} inputMode="tel" maxLength={20} value={form.phone} onChange={set('phone')} /></Field>
      {!editing && <Field label="Password" required hint="At least 6 characters. Share it with the person; they can change it after signing in."><input className={inputClass} type="text" required minLength={6} value={form.password} onChange={set('password')} autoComplete="new-password" /></Field>}
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex justify-end gap-2 border-t border-cardline pt-4">
        <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" disabled={busy}>{busy ? 'Saving...' : editing ? 'Save changes' : 'Add login'}</Button>
      </div>
    </form>
  );
}

// The HR system's own logins, and who controls what.
export default function RolesAccess() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(null); // add / edit a login
  const [reset, setReset] = useState(null); // { login, password }
  const [mine, setMine] = useState(null); // { currentPassword, newPassword }

  useEffect(() => {
    let live = true;
    api.get('/hr/team', { skipCache: true })
      .then(({ data: body }) => { if (live) setData(body); })
      .catch((err) => { if (live) setLoadError(errorText(err, 'The HR team could not be loaded. Check the connection and reload.')); });
    return () => { live = false; };
  }, []);

  const run = async (request, done) => {
    setBusy(true); setError('');
    try {
      const { data: body } = await request();
      if (body.logins) setData((prev) => ({ ...prev, logins: body.logins }));
      done(body);
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  const open = (next) => { setError(''); setNotice(''); next(); };

  const saveLogin = (event) => {
    event.preventDefault();
    const { id, ...body } = form;
    if (id) { delete body.password; run(() => api.patch(`/hr/team/${id}`, body), () => { setForm(null); setNotice('Login updated.'); }); }
    else run(() => api.post('/hr/team', body), (saved) => { setForm(null); setNotice(`${saved.login.name} can now sign in as ${saved.login.roleLabel}.`); });
  };
  const toggle = (login) => run(() => api.patch(`/hr/team/${login.id}`, { isActive: !login.isActive }), () => setNotice(login.isActive ? `${login.name}'s login is switched off. They are signed out.` : `${login.name}'s login is switched on.`));
  const saveReset = (event) => {
    event.preventDefault();
    run(() => api.patch(`/hr/team/${reset.login.id}`, { password: reset.password }), () => { setNotice(`New password set for ${reset.login.name}. They are signed out everywhere and sign in with the new one.`); setReset(null); });
  };
  const saveMine = async (event) => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const { data: body } = await api.patch('/auth/password', mine);
      if (body.token) localStorage.setItem('crm_token', body.token);
      setMine(null); setNotice('Your password is changed. You were signed out on your other devices.');
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };

  if (loadError) return <Notice tone="error">{loadError}</Notice>;
  if (!data) return <Loading>Loading the HR team...</Loading>;
  const { logins, level, can } = data;
  const admins = logins.filter((login) => login.role === HR_ROLES.ADMIN && login.isActive);

  return (
    <div className="space-y-5">
      <PageHeader title="Roles & Access" icon={ShieldCheck}
        actions={<>
          {level !== 'owner' && <Button variant="outline" onClick={() => open(() => setMine({ currentPassword: '', newPassword: '' }))}><KeyRound size={15} />Change my password</Button>}
          {can.addHrStaff && <Button onClick={() => open(() => setForm({ role: HR_ROLES.STAFF, name: '', email: '', phone: '', password: '' }))}><UserPlus size={15} />Add HR login</Button>}
        </>}>
        The people who work inside the HR system. They sign in on the same login page as everyone and see only HR.
      </PageHeader>

      {notice && <Notice tone="good">{notice}</Notice>}
      {error && !form && !reset && !mine && <Notice tone="error">{error}</Notice>}
      {level === 'owner' && admins.length === 0 && <Notice tone="warn">There is no HR Admin yet. Add a login with the role "HR Admin" to hand the HR system to someone; you stay above them.</Notice>}

      <ol className="grid gap-3 md:grid-cols-3">
        {LADDER.map(({ level: step, icon: Icon, name, does }, index) => {
          const you = step === level;
          return (
            <li key={step} className={`relative rounded-[14px] border p-4 ${you ? 'border-teal-700 bg-white shadow-card ring-1 ring-teal-700/15' : 'border-[#E8DFCB] bg-white/60'}`}>
              <div className="flex items-center gap-2.5">
                <span className={`flex h-9 w-9 items-center justify-center rounded-lg ${you ? 'bg-teal-700 text-white' : 'bg-[#E9EFE9] text-teal-700'}`}><Icon size={17} aria-hidden="true" /></span>
                <div className="min-w-0">
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-charcoal/45">Level {index + 1}</p>
                  <p className="font-display text-[15px] font-bold leading-tight text-charcoal">{name}</p>
                </div>
                {you && <Badge tone="teal" className="ml-auto">You</Badge>}
              </div>
              <p className="mt-2.5 text-[13px] leading-relaxed text-charcoal/65">{does}</p>
            </li>
          );
        })}
      </ol>

      <Panel title="HR logins" hint="A login that is switched off cannot sign in; its name stays on everything it did.">
        {logins.length === 0 && <Empty>No HR login yet.{can.addHrStaff ? ' Use "Add HR login" to make the first one.' : ''}</Empty>}
        <ul className="-my-1 divide-y divide-[#F0E8D8]">
          {logins.map((login) => (
            <li key={login.id} className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <Avatar name={login.name} />
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-charcoal">
                    <span className="truncate">{login.name}</span>
                    <Badge tone={login.role === HR_ROLES.ADMIN ? 'purple' : 'teal'}>{login.roleLabel}</Badge>
                    {login.isYou && <Badge tone="default">You</Badge>}
                    {!login.isActive && <Badge tone="danger">Switched off</Badge>}
                  </p>
                  <p className="truncate text-xs text-charcoal/55">{[login.email, login.phone, login.createdAt && `added ${formatDay(login.createdAt)}`].filter(Boolean).join(' · ')}</p>
                  {!login.isActive && login.deactivatedAt && <p className="text-xs text-charcoal/50">Switched off on {formatDay(login.deactivatedAt)}{login.deactivatedByName ? ` by ${login.deactivatedByName}` : ''}</p>}
                </div>
              </div>
              {login.canManage && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => open(() => setForm({ id: login.id, role: login.role, name: login.name, email: login.email, phone: login.phone }))}><Pencil size={13} />Edit</Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => open(() => setReset({ login, password: '' }))}><KeyRound size={13} />New password</Button>
                  <Button size="sm" variant={login.isActive ? 'outline' : 'primary'} disabled={busy} onClick={() => { setNotice(''); toggle(login); }}><Power size={13} />{login.isActive ? 'Switch off' : 'Switch on'}</Button>
                </div>
              )}
              {!login.canManage && !login.isYou && login.role === HR_ROLES.ADMIN && <p className="text-xs text-charcoal/50">Managed by the Super Admin</p>}
            </li>
          ))}
        </ul>
      </Panel>

      <Modal open={Boolean(form)} onClose={() => !busy && setForm(null)} title={form?.id ? 'Edit HR login' : 'Add an HR login'}>
        {form && <LoginForm form={form} setForm={setForm} onSubmit={saveLogin} onClose={() => setForm(null)} busy={busy} error={error} canAddAdmin={can.addHrAdmin} editing={Boolean(form.id)} />}
      </Modal>

      <Modal open={Boolean(reset)} onClose={() => !busy && setReset(null)} title="Set a new password">
        {reset && (
          <form onSubmit={saveReset} className="space-y-4">
            <p className="text-sm leading-relaxed text-charcoal/75">{reset.login.name} is signed out on every device and signs in with the new password.</p>
            <Field label="New password" required hint="At least 6 characters."><input className={inputClass} type="text" required minLength={6} value={reset.password} onChange={(event) => setReset({ ...reset, password: event.target.value })} autoComplete="new-password" autoFocus /></Field>
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => setReset(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Set password'}</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(mine)} onClose={() => !busy && setMine(null)} title="Change my password">
        {mine && (
          <form onSubmit={saveMine} className="space-y-4">
            <p className="text-sm text-charcoal/75">Signed in as {user?.email}.</p>
            <Field label="Current password" required><input className={inputClass} type="password" required value={mine.currentPassword} onChange={(event) => setMine({ ...mine, currentPassword: event.target.value })} autoComplete="current-password" autoFocus /></Field>
            <Field label="New password" required hint="At least 6 characters."><input className={inputClass} type="password" required minLength={6} value={mine.newPassword} onChange={(event) => setMine({ ...mine, newPassword: event.target.value })} autoComplete="new-password" /></Field>
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => setMine(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Change password'}</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
