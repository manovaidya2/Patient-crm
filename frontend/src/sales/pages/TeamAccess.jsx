import { useEffect, useState } from 'react';
import { KeyRound, Pencil, Power, ShieldCheck, UserPlus } from 'lucide-react';
import api from '../../api/axios.js';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Modal from '../../components/ui/Modal.jsx';
// People HR hired for a Sales job who still need their login (HR's own piece, shown where a system's logins are made).
import LoginRequests from '../../hr/components/LoginRequests.jsx';
import { formatDay } from '../constants.js';
import { errorText } from '../useSales.js';
import { Avatar, Field, Loading, Notice, PageHeader, Panel, inputClass } from '../components/SalesUi.jsx';

function LoginForm({ form, setForm, onSubmit, onClose, busy, error }) {
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  const editing = Boolean(form.id);
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <Field label="Full name" required><input className={inputClass} required minLength={2} maxLength={100} value={form.name} onChange={set('name')} autoFocus /></Field>
      <Field label="Login email" required hint="They sign in with this on the same login page as everyone."><input className={inputClass} type="email" required maxLength={120} value={form.email} onChange={set('email')} autoComplete="off" /></Field>
      <Field label="Phone"><input className={inputClass} inputMode="tel" maxLength={20} value={form.phone} onChange={set('phone')} /></Field>
      {!editing && <Field label="Password" required hint="At least 6 characters. Share it with the person."><input className={inputClass} type="text" required minLength={6} value={form.password} onChange={set('password')} autoComplete="new-password" /></Field>}
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex justify-end gap-2 border-t border-cardline pt-4">
        <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" disabled={busy}>{busy ? 'Saving...' : editing ? 'Save changes' : 'Add login'}</Button>
      </div>
    </form>
  );
}

// The Sales system's logins. Only the Super Admin opens this page.
export default function TeamAccess() {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(null); // add / edit a login
  const [reset, setReset] = useState(null); // { login, password }
  const [switchOff, setSwitchOff] = useState(null); // the login to switch off
  const [tick, setTick] = useState(0); // read the team again (a login was made from a request)

  useEffect(() => {
    let live = true;
    api.get('/sales/team', { skipCache: true })
      .then(({ data: body }) => { if (live) setData(body); })
      .catch((err) => { if (live) setLoadError(errorText(err, 'The Sales team could not be loaded. Check the connection and reload.')); });
    return () => { live = false; };
  }, [tick]);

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
    if (id) { delete body.password; run(() => api.patch(`/sales/team/${id}`, body), () => { setForm(null); setNotice('Login updated.'); }); }
    else run(() => api.post('/sales/team', body), (saved) => { setForm(null); setNotice(`${saved.login.name} can now sign in as ${saved.login.roleLabel}.`); });
  };
  const turnOn = (login) => { setNotice(''); run(() => api.patch(`/sales/team/${login.id}`, { isActive: true }), () => setNotice(`${login.name}'s login is switched on.`)); };
  const turnOff = () => run(() => api.patch(`/sales/team/${switchOff.id}`, { isActive: false }), () => { setNotice(`${switchOff.name}'s login is switched off. They are signed out.`); setSwitchOff(null); });
  const saveReset = (event) => {
    event.preventDefault();
    run(() => api.patch(`/sales/team/${reset.login.id}`, { password: reset.password }), () => { setNotice(`New password set for ${reset.login.name}. They are signed out everywhere and sign in with the new one.`); setReset(null); });
  };

  if (loadError) return <Notice tone="error">{loadError}</Notice>;
  if (!data) return <Loading>Loading the Sales team...</Loading>;
  const { logins } = data;
  const dialogOpen = Boolean(form || reset || switchOff);

  return (
    <div className="space-y-5">
      <PageHeader title="Team & Access" icon={ShieldCheck}
        actions={<Button onClick={() => open(() => setForm({ name: '', email: '', phone: '', password: '' }))}><UserPlus size={15} />Add Sales login</Button>}>
        The people who work in the Sales system. You make and change their logins here; they sign in on the same login page as everyone and see the Sales menu.
      </PageHeader>

      {notice && <Notice tone="good">{notice}</Notice>}
      {error && !dialogOpen && <Notice tone="error">{error}</Notice>}
      {/* People hired by HR for a Sales job who still need their login. */}
      <LoginRequests system="sales" onCreated={() => setTick((n) => n + 1)} />

      <Panel title="Sales logins" hint="A login that is switched off cannot sign in; its name stays on every appointment and report it made.">
        {logins.length === 0 && <p className="rounded-xl border border-dashed border-cardline px-4 py-8 text-center text-sm text-charcoal/55">No Sales login yet. Use "Add Sales login" to make the first one.</p>}
        <ul className="-my-1 divide-y divide-[#F0E8D8]">
          {logins.map((login) => (
            <li key={login.id} className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <Avatar name={login.name} />
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-charcoal">
                    <span className="truncate">{login.name}</span>
                    <Badge tone="teal">{login.roleLabel}</Badge>
                    {!login.isActive && <Badge tone="danger">Switched off</Badge>}
                  </p>
                  <p className="truncate text-xs text-charcoal/55">{[login.email, login.phone, login.createdAt && `added ${formatDay(login.createdAt)}`].filter(Boolean).join(' · ')}</p>
                  {!login.isActive && login.deactivatedAt && <p className="text-xs text-charcoal/50">Switched off on {formatDay(login.deactivatedAt)}{login.deactivatedByName ? ` by ${login.deactivatedByName}` : ''}</p>}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={busy} onClick={() => open(() => setForm({ id: login.id, name: login.name, email: login.email, phone: login.phone }))}><Pencil size={13} />Edit</Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => open(() => setReset({ login, password: '' }))}><KeyRound size={13} />New password</Button>
                {login.isActive
                  ? <Button size="sm" variant="outline" disabled={busy} onClick={() => open(() => setSwitchOff(login))}><Power size={13} />Switch off</Button>
                  : <Button size="sm" disabled={busy} onClick={() => turnOn(login)}><Power size={13} />Switch on</Button>}
              </div>
            </li>
          ))}
        </ul>
      </Panel>

      <Modal open={Boolean(form)} onClose={() => !busy && setForm(null)} title={form?.id ? 'Edit Sales login' : 'Add a Sales login'}>
        {form && <LoginForm form={form} setForm={setForm} onSubmit={saveLogin} onClose={() => setForm(null)} busy={busy} error={error} />}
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

      <Modal open={Boolean(switchOff)} onClose={() => !busy && setSwitchOff(null)} title="Switch off this login">
        {switchOff && (
          <div className="space-y-4">
            <p className="text-sm leading-relaxed text-charcoal/75"><b className="text-charcoal">{switchOff.name}</b> is signed out now and cannot sign in again until you switch the login on. Their appointments, calls and reports stay as they are.</p>
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => setSwitchOff(null)} disabled={busy}>Cancel</Button>
              <Button variant="danger" onClick={turnOff} disabled={busy}><Power size={14} />{busy ? 'Switching off...' : 'Switch off'}</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
