import { codeLetter } from '../../constants.js';
import { inputClass } from '../../components/HrUi.jsx';
import { AWAY_CODES, CODE_STYLE, WORK_CODES, codeName } from './shared.js';

// The value of the status box for a mark (or a month cell): a code, or a leave by its type
// ('leave:CL' = a full day of casual leave, 'half:CL' = half a day of it).
export const statusValue = (mark) => (mark?.leave && mark.leaveType ? `${mark.half ? 'half' : 'leave'}:${mark.leaveType}` : mark?.code || '');
// 'leave:CL' -> { leaveType: 'CL', halfDay: false }; a plain code -> null.
export const leaveOf = (value) => (value.includes(':') ? { leaveType: value.split(':')[1], halfDay: value.startsWith('half:') } : null);

// The status of a day. Leave is chosen by its type (paid or unpaid comes from the type, HR Settings), with what the
// person has left of it: choosing one makes an approved leave, so the balance and the payroll follow by themselves.
export default function StatusSelect({ value, onChange, leaveTypes = [], leaveLeft = {}, emptyLabel = 'Not marked', disabled = false, code = '', label }) {
  const left = (type, need) => {
    const n = leaveLeft?.[type.code];
    if (n === null || n === undefined) return { text: '', none: false };
    return { text: ` · ${Math.max(n, 0)} left`, none: n < need };
  };
  const option = (kind, type, need) => {
    const v = `${kind}:${type.code}`;
    const l = left(type, need);
    return <option key={v} value={v} disabled={l.none && v !== value}>{type.name} · {type.paid === false ? 'unpaid' : 'paid'}{l.text}</option>;
  };
  return (
    <select aria-label={label} className={`${inputClass} ${code ? CODE_STYLE[code] : ''}`} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
      <option value="">{emptyLabel}</option>
      <optgroup label="At work">{WORK_CODES.map((c) => <option key={c} value={c}>{codeLetter(c)} · {codeName(c)}</option>)}</optgroup>
      <optgroup label="Leave, full day">{leaveTypes.map((type) => option('leave', type, 1))}</optgroup>
      <optgroup label="Leave, half day">{leaveTypes.map((type) => option('half', type, 0.5))}</optgroup>
      <optgroup label="Not at work">{AWAY_CODES.map((c) => <option key={c} value={c}>{c} · {codeName(c)}</option>)}</optgroup>
    </select>
  );
}
