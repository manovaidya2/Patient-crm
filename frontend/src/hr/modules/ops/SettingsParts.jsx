import { Plus, Trash2 } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import { Field, Notice, Panel, inputClass } from '../../components/HrUi.jsx';

// The settings the HR modules read besides timing, weekly off, departments and holidays (see the server's
// utils/settings.js for the ranges and the rules across fields).
export const NUMBER_KEYS = [
  'lateToHalfDay', 'trpDays', 'trpSelect', 'trpExtend', 'noticeProbationDays', 'noticeConfirmedDays', 'incrementMonths', 'minTenureMonths', 'pipDays',
  'ivAdvance', 'ivHold', 'ivMinRated', 'ivCommonWeight', 'ivRoleWeight', 'wKpi', 'wAttendance', 'wFeedback', 'pfRate', 'esiRate', 'esiCeiling',
];

const Num = ({ form, change, locked, k, label, hint, min = 0, max = 100, step = 1, suffix }) => (
  <Field label={label} hint={hint}>
    <span className="flex items-center gap-2">
      <input className={inputClass} type="number" min={min} max={max} step={step} disabled={locked} value={form[k]} onChange={(event) => change({ [k]: event.target.value })} />
      {suffix && <span className="shrink-0 text-xs text-charcoal/55">{suffix}</span>}
    </span>
  </Field>
);
const sum = (form, keys) => keys.reduce((total, key) => total + (Number(form[key]) || 0), 0);
const Check = ({ ok, children }) => <p className={`mt-3 rounded-lg px-3 py-2 text-[12.5px] ${ok ? 'bg-offwhite-100 text-charcoal/70' : 'bg-[#FBECE9] text-[#8C3B2E]'}`} role={ok ? undefined : 'alert'}>{children}</p>;

export function MoreSettings({ form, change, locked }) {
  const p = { form, change, locked };
  const perf = sum(form, ['wKpi', 'wAttendance', 'wFeedback']);
  const iv = sum(form, ['ivCommonWeight', 'ivRoleWeight']);
  const ivOk = Number(form.ivHold) < Number(form.ivAdvance);
  const trpOk = Number(form.trpExtend) < Number(form.trpSelect);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel title="Attendance and payroll days" hint="Read by Attendance & Leave and Payroll.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Num {...p} k="lateToHalfDay" label="Late marks that make a half day" hint="In a month. 0 = never." max={31} />
          <Field label="Unmarked days in payroll" hint="A working day with no attendance entry.">
            <select className={inputClass} disabled={locked} value={form.unmarkedDay} onChange={(event) => change({ unmarkedDay: event.target.value })}>
              <option value="paid">Count as paid</option>
              <option value="unpaid">Count as loss of pay</option>
            </select>
          </Field>
        </div>
      </Panel>

      <Panel title="Joining, TRP and notice" hint="Read by Onboarding & TRP, Performance and Exit.">
        <div className="grid gap-3 sm:grid-cols-3">
          <Num {...p} k="trpDays" label="TRP days" max={30} />
          <Num {...p} k="trpSelect" label="TRP: select at" suffix="%" min={1} />
          <Num {...p} k="trpExtend" label="TRP: extend from" suffix="%" />
          <Num {...p} k="noticeProbationDays" label="Notice on probation" suffix="days" max={180} />
          <Num {...p} k="noticeConfirmedDays" label="Notice after confirmation" suffix="days" max={180} />
        </div>
        <Check ok={trpOk}>{trpOk ? `Select at ${form.trpSelect}% or more, extend from ${form.trpExtend}%, below that not selected.` : 'The extend score must be below the select score.'}</Check>
      </Panel>

      <Panel title="Interviews" hint="Read by Interviews. Overall = common questions × weight + position questions × weight.">
        <div className="grid gap-3 sm:grid-cols-3">
          <Num {...p} k="ivAdvance" label="Advance at" suffix="%" min={1} />
          <Num {...p} k="ivHold" label="Hold from" suffix="%" />
          <Num {...p} k="ivMinRated" label="Rate at least" suffix="questions" min={1} max={50} />
          <Num {...p} k="ivCommonWeight" label="Common questions weight" suffix="%" />
          <Num {...p} k="ivRoleWeight" label="Position questions weight" suffix="%" />
        </div>
        <Check ok={ivOk && iv === 100}>{!ivOk ? 'The hold score must be below the advance score.' : iv !== 100 ? `The two question weights add up to ${iv}; they must add up to 100.` : `Advance at ${form.ivAdvance}% with no must-ask answer rated 1 or 2; hold from ${form.ivHold}%; else reject.`}</Check>
      </Panel>

      <Panel title="Performance and growth" hint="Read by Performance & Growth. Score = KPIs + attendance + feedback.">
        <div className="grid gap-3 sm:grid-cols-3">
          <Num {...p} k="wKpi" label="Weight: KPIs" suffix="%" />
          <Num {...p} k="wAttendance" label="Weight: attendance" suffix="%" />
          <Num {...p} k="wFeedback" label="Weight: feedback" suffix="%" />
          <Num {...p} k="incrementMonths" label="Increment cycle" suffix="months" min={1} max={60} />
          <Num {...p} k="minTenureMonths" label="Minimum service for an increment" suffix="months" max={60} />
          <Num {...p} k="pipDays" label="PIP length" suffix="days" min={7} max={180} />
        </div>
        <Check ok={perf === 100}>{perf === 100 ? 'The three weights add up to 100.' : `The three weights add up to ${perf}; they must add up to 100.`}</Check>
      </Panel>

      <Panel title="Statutory deductions" hint="Off by default. Turn on only after your accountant confirms applicability, rates and ceilings.">
        <div className="space-y-3">
          <label className="flex items-center gap-2 text-sm text-charcoal"><input type="checkbox" className="h-4 w-4 accent-teal-700" disabled={locked} checked={form.pfOn} onChange={(event) => change({ pfOn: event.target.checked })} />Provident Fund on basic salary</label>
          {form.pfOn && <div className="max-w-[12rem]"><Num {...p} k="pfRate" label="PF rate" suffix="%" step={0.01} /></div>}
          <label className="flex items-center gap-2 text-sm text-charcoal"><input type="checkbox" className="h-4 w-4 accent-teal-700" disabled={locked} checked={form.esiOn} onChange={(event) => change({ esiOn: event.target.checked })} />ESI on earned gross, up to a gross ceiling</label>
          {form.esiOn && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Num {...p} k="esiRate" label="ESI employee rate" suffix="%" step={0.01} />
              <Num {...p} k="esiCeiling" label="ESI gross ceiling" suffix="₹" max={10000000} />
            </div>
          )}
          <p className="text-[12px] text-charcoal/55">TDS is entered by hand per employee in the payroll run.</p>
        </div>
      </Panel>
    </div>
  );
}

// Leave types: code, name, days a year, paid or not.
export function LeaveTypesEditor({ rows, onChange, locked }) {
  const set = (index, patch) => onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const codes = rows.map((r) => String(r.code || '').trim().toUpperCase());
  const duplicate = codes.find((code, i) => code && codes.indexOf(code) !== i);
  return (
    <Panel title="Leave types" hint="Offered when leave is recorded. Days a year is the yearly allowance (0 = no fixed allowance)."
      action={!locked && rows.length < 20 && <Button size="sm" variant="outline" onClick={() => onChange([...rows, { code: '', name: '', daysPerYear: '0', paid: true }])}><Plus size={14} />Add leave type</Button>}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[30rem] text-left text-[13px]">
          <thead className="text-[11px] font-bold uppercase tracking-wide text-charcoal/55">
            <tr><th className="py-2 pr-2">Code</th><th className="py-2 pr-2">Name</th><th className="w-28 py-2 pr-2">Days a year</th><th className="w-24 py-2 pr-2">Paid</th><th className="w-10" /></tr>
          </thead>
          <tbody className="divide-y divide-[#F0E8D8]">
            {rows.map((row, index) => (
              <tr key={index}>
                <td className="py-1.5 pr-2"><input aria-label="Code" className={`${inputClass} w-20 uppercase`} maxLength={6} disabled={locked} value={row.code} onChange={(event) => set(index, { code: event.target.value.toUpperCase() })} /></td>
                <td className="py-1.5 pr-2"><input aria-label="Name" className={inputClass} maxLength={60} disabled={locked} value={row.name} onChange={(event) => set(index, { name: event.target.value })} /></td>
                <td className="py-1.5 pr-2"><input aria-label="Days a year" className={inputClass} type="number" min={0} max={365} step={0.5} disabled={locked} value={row.daysPerYear} onChange={(event) => set(index, { daysPerYear: event.target.value })} /></td>
                <td className="py-1.5 pr-2">
                  <select aria-label="Paid" className={inputClass} disabled={locked} value={row.paid ? 'yes' : 'no'} onChange={(event) => set(index, { paid: event.target.value === 'yes' })}><option value="yes">Paid</option><option value="no">Unpaid</option></select>
                </td>
                <td className="py-1.5">{!locked && rows.length > 1 && <button type="button" aria-label={`Remove ${row.code || 'this leave type'}`} title="Remove" className="rounded-md p-1.5 text-charcoal/45 hover:bg-[#FBECE9] hover:text-[#8C3B2E]" onClick={() => onChange(rows.filter((_, i) => i !== index))}><Trash2 size={14} /></button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {duplicate && <div className="mt-3"><Notice tone="error">Leave code {duplicate} is in the list twice.</Notice></div>}
      <p className="mt-2 text-[12px] text-charcoal/55">Removing a leave type here does not change leave already recorded with it.</p>
    </Panel>
  );
}
