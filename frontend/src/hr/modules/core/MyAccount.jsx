import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import { useAuth } from '../../../context/AuthContext.jsx';
import { errorText } from '../../useHr.js';
import { Field, Notice, PageHeader, Panel, inputClass } from '../../components/HrUi.jsx';

// The signed-in person's own login: who they are and their password.
export default function MyAccount() {
  const { user } = useAuth();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });

  const save = async (event) => {
    event.preventDefault();
    if (form.newPassword !== form.confirm) { setError('The two new passwords are not the same.'); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      const { data } = await api.patch('/auth/password', { currentPassword: form.currentPassword, newPassword: form.newPassword });
      if (data.token) localStorage.setItem('crm_token', data.token);
      setForm({ currentPassword: '', newPassword: '', confirm: '' });
      setNotice('Your password is changed. You were signed out on your other devices.');
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };

  return (
    <div className="max-w-xl space-y-5">
      <PageHeader title="My account" icon={KeyRound}>Signed in as {user?.name} ({user?.roleLabel}).</PageHeader>
      {notice && <Notice tone="good">{notice}</Notice>}
      {user?.isSuperAdmin ? <Notice>The Super Admin's login is changed from Operation &gt; Settings.</Notice> : (
        <Panel title="Change my password">
          <form onSubmit={save} className="space-y-4">
            <Field label="Login email"><input className={inputClass} value={user?.email || ''} disabled /></Field>
            <Field label="Current password" required><input className={inputClass} type="password" required value={form.currentPassword} onChange={set('currentPassword')} autoComplete="current-password" /></Field>
            <Field label="New password" required hint="At least 6 characters."><input className={inputClass} type="password" required minLength={6} value={form.newPassword} onChange={set('newPassword')} autoComplete="new-password" /></Field>
            <Field label="New password again" required><input className={inputClass} type="password" required minLength={6} value={form.confirm} onChange={set('confirm')} autoComplete="new-password" /></Field>
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex justify-end"><Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Change password'}</Button></div>
          </form>
        </Panel>
      )}
    </div>
  );
}
