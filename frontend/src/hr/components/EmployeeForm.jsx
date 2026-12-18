import { useMemo, useState } from 'react';
import api from '../../api/axios.js';
import Button from '../../components/ui/Button.jsx';
import Modal from '../../components/ui/Modal.jsx';
import { BLOOD_GROUPS, EMPLOYMENT_TYPES, GENDERS, ROLE_FAMILIES, STATUS, WEEKDAYS, formatClock, formatMoney } from '../constants.js';
import PersonSelect from './PersonSelect.jsx';
import usePeople from '../usePeople.js';
import { errorText } from '../useHr.js';
import { Field, Notice, inputClass } from './HrUi.jsx';

const blank = { name: '', email: '', system: 'operation', code: '', phone: '', department: '', designation: '', employmentType: 'full_time', status: 'active', joiningDate: '', confirmationDate: '', exitDate: '', weeklyOff: '', shiftStart: '', shiftEnd: '', dob: '', gender: '', bloodGroup: '', address: '', emergency: { name: '', relation: '', phone: '' }, notes: '', roleFamily: '', reportsTo: '', pay: { ctc: '', basic: '', hra: '', allowance: '' }, bank: { accountName: '', accountNumber: '', ifsc: '', bankName: '', pan: '' } };
const moneyText = (value) => (value ? String(value) : '');

// What the form starts with: only what HR itself has typed. A value that comes from the person's role or from the
// office (department, timing, weekly off) stays empty here, so it keeps following its source until HR changes it.
const startOf = (person) => (!person ? blank : {
  ...blank,
  name: person.name, email: person.email, system: person.system, code: person.code,
  phone: person.hasLogin ? person.own.phone : person.phone,
  department: person.hasLogin ? person.own.department : person.department,
  designation: person.hasLogin ? person.own.designation : person.designation,
  employmentType: person.employmentType, status: person.status,
  joiningDate: person.joiningDate, confirmationDate: person.confirmationDate, exitDate: person.exitDate,
  weeklyOff: person.ownWeeklyOff ? String(person.weeklyOff) : '',
  shiftStart: person.ownShift ? person.shiftStart : '', shiftEnd: person.ownShift ? person.shiftEnd : '',
  dob: person.dob, gender: person.gender, bloodGroup: person.bloodGroup, address: person.address,
  emergency: { ...person.emergency }, notes: person.notes,
  roleFamily: person.roleFamily || '', reportsTo: person.reportsTo || '',
  pay: { ctc: moneyText(person.pay?.ctc), basic: moneyText(person.pay?.basic), hra: moneyText(person.pay?.hra), allowance: moneyText(person.pay?.allowance) },
  bank: { ...blank.bank, ...(person.bank || {}) },
});

const Group = ({ title, children }) => (
  <fieldset className="space-y-3">
    <legend className="mb-1 text-[11px] font-bold uppercase tracking-[0.12em] text-sage">{title}</legend>
    <div className="grid gap-3 sm:grid-cols-2">{children}</div>
  </fieldset>
);

// Add a person who works without a login (`person` empty), or edit HR's details of anyone.
export default function EmployeeForm({ open, person = null, systems = [], departments = [], office, onClose, onSaved }) {
  const adding = !person;
  const { everyone } = usePeople();
  const hasLogin = Boolean(person?.hasLogin);
  const initial = useMemo(() => startOf(person), [person]);
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const setEmergency = (key) => (event) => setForm((prev) => ({ ...prev, emergency: { ...prev.emergency, [key]: event.target.value } }));
  const setPay = (key) => (event) => setForm((prev) => ({ ...prev, pay: { ...prev.pay, [key]: event.target.value } }));
  const setBank = (key) => (event) => setForm((prev) => ({ ...prev, bank: { ...prev.bank, [key]: event.target.value } }));
  // The sample's split of a monthly CTC: basic 60%, HRA 25%, the rest allowances.
  const splitCtc = () => { const ctc = Number(form.pay.ctc) || 0; if (!ctc) return; const basic = Math.round(ctc * 0.6); const hra = Math.round(ctc * 0.25); setForm((prev) => ({ ...prev, pay: { ctc: String(ctc), basic: String(basic), hra: String(hra), allowance: String(ctc - basic - hra) } })); };
  const gross = ['basic', 'hra', 'allowance'].reduce((sum, key) => sum + (Number(form.pay[key]) || 0), 0);
  const departmentOptions = [...new Set([...departments, form.department].filter(Boolean))];

  const submit = async (event) => {
    event.preventDefault();
    // Only what was changed is sent, so untouched details keep following the role and the office.
    const changed = Object.fromEntries(Object.entries(form).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(initial[key])));
    if (hasLogin) { delete changed.name; delete changed.email; delete changed.system; }
    if (!adding && !Object.keys(changed).length) { setError('Nothing was changed.'); return; }
    setBusy(true); setError('');
    try {
      const { data } = adding ? await api.post('/hr/employees', { ...form, weeklyOff: form.weeklyOff }) : await api.patch(`/hr/employees/${person.id}`, changed);
      onSaved(data);
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={() => !busy && onClose()} title={adding ? 'Add an employee without a login' : `Edit ${person.name}`} className="max-w-2xl">
      <form onSubmit={submit} className="space-y-5">
        {adding && <Notice>For housekeeping, security and others who do not use the CRM. Anyone with a login already shows in Employees: do not add them again here.</Notice>}
        {hasLogin && <Notice>Name, login email and role come from {person.managedAt || person.systemName} and are changed there.</Notice>}

        {!hasLogin && (
          <Group title="Person">
            <Field label="Full name" required><input className={inputClass} required maxLength={100} value={form.name} onChange={set('name')} autoFocus /></Field>
            <Field label="Email"><input className={inputClass} type="email" maxLength={120} value={form.email} onChange={set('email')} /></Field>
            {systems.length > 1 && (
              <Field label="Works in" hint="The business system this person belongs to.">
                <select className={inputClass} value={form.system} onChange={set('system')}>{systems.map((system) => <option key={system.key} value={system.key}>{system.name}</option>)}</select>
              </Field>
            )}
          </Group>
        )}

        <Group title="Job">
          <Field label="Department" required={!hasLogin} hint={hasLogin && person.roleDepartment ? `Empty = as per role (${person.roleDepartment})` : undefined}>
            <select className={inputClass} required={!hasLogin} value={form.department} onChange={set('department')}>
              <option value="">{hasLogin && person.roleDepartment ? `As per role: ${person.roleDepartment}` : 'Choose a department'}</option>
              {departmentOptions.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </Field>
          <Field label="Designation" required={!hasLogin}><input className={inputClass} required={!hasLogin} maxLength={80} value={form.designation} onChange={set('designation')} placeholder={hasLogin ? person.roleLabel : 'e.g. Housekeeping'} /></Field>
          <Field label="Employment type">
            <select className={inputClass} value={form.employmentType} onChange={set('employmentType')}>{Object.entries(EMPLOYMENT_TYPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
          </Field>
          <Field label="Status">
            <select className={inputClass} value={form.status} onChange={set('status')}>{Object.entries(STATUS).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}</select>
          </Field>
          <Field label="Joining date"><input className={inputClass} type="date" value={form.joiningDate} onChange={set('joiningDate')} /></Field>
          <Field label="Confirmation date" hint="The day probation ended."><input className={inputClass} type="date" value={form.confirmationDate} onChange={set('confirmationDate')} /></Field>
          {(form.status === 'exited' || form.status === 'notice' || form.exitDate) && (
            <Field label="Last working day" required={form.status === 'exited'}><input className={inputClass} type="date" required={form.status === 'exited'} value={form.exitDate} onChange={set('exitDate')} /></Field>
          )}
          <Field label="Role family" hint="Decides the interview kit, TRP module and KPIs.">
            <select className={inputClass} value={form.roleFamily} onChange={set('roleFamily')}>
              <option value="">{hasLogin ? 'As per role' : 'Choose'}</option>
              {ROLE_FAMILIES.map((family) => <option key={family.key} value={family.key}>{family.name}</option>)}
            </select>
          </Field>
          <Field label="Reports to" hint="Their senior. Leave approval can move to the senior later.">
            <PersonSelect value={everyone.find((p) => p.profileId && p.profileId === form.reportsTo)?.id || form.reportsTo} onChange={(value, chosen) => setForm((prev) => ({ ...prev, reportsTo: chosen?.profileId || value }))} placeholder="No one chosen" filter={(p) => !person || (p.id !== person.id && p.profileId !== person.profileId)} />
          </Field>
          {!adding && <Field label="Employee code" hint="Given by the system. Change it only to match your paper records."><input className={inputClass} maxLength={12} value={form.code} onChange={set('code')} placeholder="Given on the first save" /></Field>}
        </Group>

        <Group title="Timing">
          <Field label="Weekly off">
            <select className={inputClass} value={form.weeklyOff} onChange={set('weeklyOff')}>
              <option value="">Same as the office{office ? ` (${WEEKDAYS[office.weeklyOff]})` : ''}</option>
              {WEEKDAYS.map((day, index) => <option key={day} value={index}>{day}</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Own start time"><input className={inputClass} type="time" value={form.shiftStart} onChange={set('shiftStart')} /></Field>
            <Field label="Own end time"><input className={inputClass} type="time" value={form.shiftEnd} onChange={set('shiftEnd')} /></Field>
            {office && <p className="col-span-2 -mt-1 text-[11.5px] text-charcoal/55">Leave both empty for the office timing ({formatClock(office.shiftStart)} to {formatClock(office.shiftEnd)}).</p>}
          </div>
        </Group>

        <Group title="Salary (monthly)">
          <Field label="CTC per month (₹)" hint={<button type="button" className="font-semibold text-sage hover:text-charcoal" onClick={splitCtc}>Split as basic 60%, HRA 25%, rest allowance</button>}><input className={inputClass} inputMode="numeric" value={form.pay.ctc} onChange={setPay('ctc')} /></Field>
          <Field label="Basic (₹)"><input className={inputClass} inputMode="numeric" value={form.pay.basic} onChange={setPay('basic')} /></Field>
          <Field label="HRA (₹)"><input className={inputClass} inputMode="numeric" value={form.pay.hra} onChange={setPay('hra')} /></Field>
          <Field label="Allowances (₹)" hint={gross ? `Gross ${formatMoney(gross)} a month` : undefined}><input className={inputClass} inputMode="numeric" value={form.pay.allowance} onChange={setPay('allowance')} /></Field>
        </Group>

        <Group title="Bank and tax">
          <Field label="Account holder"><input className={inputClass} maxLength={100} value={form.bank.accountName} onChange={setBank('accountName')} /></Field>
          <Field label="Account number"><input className={inputClass} inputMode="numeric" maxLength={30} value={form.bank.accountNumber} onChange={setBank('accountNumber')} /></Field>
          <Field label="IFSC"><input className={inputClass} maxLength={11} value={form.bank.ifsc} onChange={setBank('ifsc')} placeholder="e.g. HDFC0001234" /></Field>
          <Field label="Bank"><input className={inputClass} maxLength={80} value={form.bank.bankName} onChange={setBank('bankName')} /></Field>
          <Field label="PAN"><input className={inputClass} maxLength={10} value={form.bank.pan} onChange={setBank('pan')} /></Field>
        </Group>

        <Group title="Personal">
          <Field label="Phone" hint={hasLogin && person.loginPhone ? `Empty = the login's number (${person.loginPhone})` : undefined}><input className={inputClass} inputMode="tel" maxLength={20} value={form.phone} onChange={set('phone')} /></Field>
          <Field label="Date of birth"><input className={inputClass} type="date" value={form.dob} onChange={set('dob')} /></Field>
          <Field label="Gender">
            <select className={inputClass} value={form.gender} onChange={set('gender')}><option value="">Not filled</option>{Object.entries(GENDERS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
          </Field>
          <Field label="Blood group">
            <select className={inputClass} value={form.bloodGroup} onChange={set('bloodGroup')}><option value="">Not filled</option>{BLOOD_GROUPS.map((group) => <option key={group} value={group}>{group}</option>)}</select>
          </Field>
          <Field label="Address" className="sm:col-span-2"><textarea className={`${inputClass} min-h-[64px]`} maxLength={400} value={form.address} onChange={set('address')} /></Field>
        </Group>

        <Group title="Emergency contact">
          <Field label="Name"><input className={inputClass} maxLength={100} value={form.emergency.name} onChange={setEmergency('name')} /></Field>
          <Field label="Relation"><input className={inputClass} maxLength={40} value={form.emergency.relation} onChange={setEmergency('relation')} placeholder="e.g. Father" /></Field>
          <Field label="Phone"><input className={inputClass} inputMode="tel" maxLength={20} value={form.emergency.phone} onChange={setEmergency('phone')} /></Field>
        </Group>

        <Field label="Notes"><textarea className={`${inputClass} min-h-[64px]`} maxLength={1000} value={form.notes} onChange={set('notes')} /></Field>

        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-2 border-t border-cardline pt-4">
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Saving...' : adding ? 'Add employee' : 'Save changes'}</Button>
        </div>
      </form>
    </Modal>
  );
}
