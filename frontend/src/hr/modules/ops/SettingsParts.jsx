import { Plus, Trash2 } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import { Field, Notice, Panel, inputClass } from '../../components/HrUi.jsx';
import { addMinutes, formatClock, todayDay } from '../../constants.js';

// The settings the HR modules read besides timing, weekly off, departments and holidays (see the server's
// utils/settings.js for the ranges and the rules across fields).
export const NUMBER_KEYS = [
  'shortLeaveUntilMinutes', 'halfDayUntilMinutes', 'halfDayLeaveAfterMinutes', 'earlyShortLeaveMinutes', 'shortLeavesFree', 'halfDaysFree', 'shortLeaveCutDays', 'lunchMinutes', 'teaMinutes', 'fullDayHours', 'absentBelowHours', 'leaveBlockAfter',
  'trpDays', 'trpSelect', 'trpExtend', 'noticeProbationDays', 'noticeConfirmedDays', 'incrementMonths', 'minTenureMonths', 'pipDays',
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

// The attendance rules: what a start time, a lunch and an end time make of a day. Every staff member's Start day /
// Start lunch / End day is judged by these (counted from the person's own shift), and HR sees the result.
function AttendanceRules({ form, change, locked }) {
  const p = { form, change, locked };
  const n = (key) => Number(form[key]) || 0;
  const grace = n('graceMinutes'); const until = n('shortLeaveUntilMinutes'); const halfUntil = n('halfDayUntilMinutes'); const halfFrom = n('halfDayLeaveAfterMinutes'); const early = n('earlyShortLeaveMinutes');
  const at = (clock, minutes) => formatClock(addMinutes(clock, minutes));
  const cut = n('shortLeaveCutDays');
  const cutText = cut === 0.25 ? "a quarter of a day's pay" : cut === 0.5 ? "half a day's pay" : cut === 0 ? 'no pay' : `${cut} of a day's pay`;
  const problem = until < grace ? 'The short-leave limit must be at least the grace minutes.' : halfUntil < until ? 'The half-day limit must be after the short-leave limit.' : Number(form.absentBelowHours) >= Number(form.fullDayHours) ? '"Absent below" must be less than the working hours of a full day.' : '';
  const GOOD = 'text-[#1F6B41]'; const WARN = 'text-[#7C5B2E]'; const BAD = 'text-[#9F1D1D]';
  const row = (when, what, tone = '') => <li key={when} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-1.5"><span className="text-charcoal/75">{when}</span><b className={tone || 'text-charcoal'}>{what}</b></li>;
  return (
    <Panel title="Attendance rules" className="lg:col-span-2" hint="Staff press Start day, Start lunch, Tea break and End day on their own panel. During a lunch or a tea break their screen stays locked until they end it. These rules decide what the day counts as, and what it costs, by themselves. Minutes are counted from each person's own shift.">
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-4">
          <div>
            <p className="mb-2 text-[12.5px] font-bold uppercase tracking-wide text-charcoal/45">Coming late</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Num {...p} k="shortLeaveUntilMinutes" label="Short leave: start before" hint={`Minutes after the shift start. Now: before ${at(form.shiftStart, until)}. From that time it is a Half day.`} max={720} suffix="min" />
              <Num {...p} k="halfDayUntilMinutes" label="Half day: start before" hint={`Minutes after the shift start. Now: before ${at(form.shiftStart, halfUntil)}. From that time the day is Absent.`} max={1440} suffix="min" />
            </div>
          </div>
          <div>
            <p className="mb-2 text-[12.5px] font-bold uppercase tracking-wide text-charcoal/45">Leaving early</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Num {...p} k="earlyShortLeaveMinutes" label="Short leave: end within" hint={`Minutes before the shift end. Now: from ${at(form.shiftEnd, -early)}. 0 = leaving early is never a short leave.`} max={720} suffix="min" />
              <Num {...p} k="halfDayLeaveAfterMinutes" label="Half day: end not before" hint={`Minutes after the shift start. Now: ${at(form.shiftStart, halfFrom)}. Leaving earlier makes the day Absent.`} max={1440} suffix="min" />
            </div>
          </div>
          <div>
            <p className="mb-2 text-[12.5px] font-bold uppercase tracking-wide text-charcoal/45">Every month, and what it costs</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Num {...p} k="shortLeavesFree" label="Free short leaves a month" hint="Paid in full. After these, each short leave cuts pay." max={31} />
              <Num {...p} k="halfDaysFree" label="Free half days a month" hint="Paid in full. After these, each half day cuts half a day's pay." max={31} />
              <Num {...p} k="shortLeaveCutDays" label="Pay cut of a short leave" hint="Part of a day's pay. 0.25 = a quarter (half of a half day)." max={1} step={0.05} suffix="day" />
              <Field label="A half day after the free ones" hint="Half a day's pay, or half a day of paid leave if any is left.">
                <select className={inputClass} disabled={locked} value={form.halfDayFrom} onChange={(event) => change({ halfDayFrom: event.target.value })}>
                  <option value="salary">Cut half a day's pay</option>
                  <option value="leave">Take it from the paid leave balance first</option>
                </select>
              </Field>
            </div>
          </div>
          <div>
            <p className="mb-2 text-[12.5px] font-bold uppercase tracking-wide text-charcoal/45">Lunch, tea break and hours</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Num {...p} k="lunchMinutes" label="Lunch allowed" hint="Longer is flagged. Not working time." max={180} suffix="min" />
              <Num {...p} k="teaMinutes" label="Tea break allowed" hint="One a day, after lunch. Longer is flagged. Not working time." max={120} suffix="min" />
              <Num {...p} k="fullDayHours" label="Full day (minimum hours)" hint="A day with fewer working hours is shown in red to HR." max={16} step={0.5} suffix="h" />
              <Num {...p} k="absentBelowHours" label="Absent below" hint="Hours worked by End day." max={12} step={0.5} suffix="h" />
            </div>
          </div>
        </div>
        <div>
          <p className="mb-1 text-[12.5px] font-semibold text-charcoal">How a day is marked with these values (office shift {formatClock(form.shiftStart)} to {formatClock(form.shiftEnd)})</p>
          <ul className="divide-y divide-[#F0E8D8] rounded-lg border border-[#E8DFCB] bg-offwhite-100/60 px-3 text-[13px]">
            {row(`Start by ${at(form.shiftStart, grace)}`, 'On time', GOOD)}
            {row(`Start after ${at(form.shiftStart, grace)}, before ${at(form.shiftStart, until)}`, 'Short leave', WARN)}
            {row(`Start from ${at(form.shiftStart, until)}, before ${at(form.shiftStart, halfUntil)}`, 'Half day', BAD)}
            {row(`Start from ${at(form.shiftStart, halfUntil)}`, 'Absent', BAD)}
            {row(`End at ${formatClock(form.shiftEnd)} or later`, 'On time', GOOD)}
            {early > 0 && row(`End from ${at(form.shiftEnd, -early)}, before ${formatClock(form.shiftEnd)}`, 'Short leave', WARN)}
            {row(`End from ${at(form.shiftStart, halfFrom)}, before ${at(form.shiftEnd, -early)}`, 'Half day', BAD)}
            {row(`End before ${at(form.shiftStart, halfFrom)}`, 'Absent', BAD)}
            {row('Came late and left early on the same day', 'Half day (Absent if a half day at both ends)', BAD)}
            {row(`Worked less than ${form.absentBelowHours || 0} hours`, 'Absent', BAD)}
            {row(`Worked less than ${form.fullDayHours || 0} hours`, 'Shown in red to HR', BAD)}
            {row(`Lunch longer than ${form.lunchMinutes || 0} minutes`, 'Flag: long lunch')}
            {row(`Tea break longer than ${form.teaMinutes || 0} minutes`, 'Flag: long tea break')}
            {row('Approved half-day leave that day', 'No penalty')}
          </ul>
          <p className="mb-1 mt-3 text-[12.5px] font-semibold text-charcoal">What it costs (a day's pay = monthly salary ÷ the days set on the Salary tab)</p>
          <ul className="divide-y divide-[#F0E8D8] rounded-lg border border-[#E8DFCB] bg-offwhite-100/60 px-3 text-[13px]">
            {row(`First ${n('shortLeavesFree')} short leave${n('shortLeavesFree') === 1 ? '' : 's'} of a month`, 'Free', GOOD)}
            {row('Every short leave after that', `Cuts ${cutText}`, WARN)}
            {row(`First ${n('halfDaysFree')} half day${n('halfDaysFree') === 1 ? '' : 's'} of a month`, 'Free', GOOD)}
            {row('Every half day after that', form.halfDayFrom === 'leave' ? 'Half a day of paid leave, else half a day\'s pay' : "Cuts half a day's pay", BAD)}
            {row('Absent, or unpaid leave', "Cuts a day's pay", BAD)}
            {row('Paid leave (casual, sick ...) within the balance', 'No cut', GOOD)}
          </ul>
          <p className="mt-2 text-xs leading-relaxed text-charcoal/55">A day already marked keeps its status: a change here applies from the next press. The free ones are counted in date order when the month's pay is worked out. HR can still set a day by hand with a reason (a client visit, the system was down). Casual leave earned a month is set in Leave types below (12 a year = 1 a month).</p>
        </div>
      </div>
      {problem && <Check ok={false}>{problem}</Check>}
    </Panel>
  );
}

export function MoreSettings({ form, change, locked }) {
  const p = { form, change, locked };
  const perf = sum(form, ['wKpi', 'wAttendance', 'wFeedback']);
  const iv = sum(form, ['ivCommonWeight', 'ivRoleWeight']);
  const ivOk = Number(form.ivHold) < Number(form.ivAdvance);
  const trpOk = Number(form.trpExtend) < Number(form.trpSelect);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <AttendanceRules {...p} />
      <Panel title="Payroll days" hint="Read by Payroll.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Unmarked days in payroll" hint="A working day with no attendance entry.">
            <select className={inputClass} disabled={locked} value={form.unmarkedDay} onChange={(event) => change({ unmarkedDay: event.target.value, ...(event.target.value === 'absent' && !form.absentFrom ? { absentFrom: todayDay() } : {}) })}>
              <option value="absent">Absent (no Start day and no leave)</option>
              <option value="paid">Count as paid</option>
              <option value="unpaid">Count as loss of pay</option>
            </select>
          </Field>
          {form.unmarkedDay === 'absent' && (
            <Field label="Absent from" hint="Days before this are counted as paid, so months from before the day clock are not cut.">
              <input type="date" className={inputClass} disabled={locked} value={form.absentFrom} onChange={(event) => change({ absentFrom: event.target.value })} />
            </Field>
          )}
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

// Staff ask for leave from their own panel; asking closes for the month after this many days of one leave type
// (2 casual leave days by default) until HR opens it for the person in Leave requests.
export function LeaveBlockSettings({ form, change, locked }) {
  const n = Number(form.leaveBlockAfter) || 0;
  const typeName = form.leaveTypes.find((t) => t.code === form.leaveBlockType)?.name || form.leaveBlockType;
  return (
    <Panel title="Asking for leave from their own panel" hint="Staff see their leave and ask for it with a photo of the filled leave form. HR approves it in Leave requests.">
      <div className="grid gap-3 sm:grid-cols-2">
        <Num form={form} change={change} locked={locked} k="leaveBlockAfter" label="Close asking after" hint="Days of this leave type in a month. 0 = never close." max={31} suffix="days" />
        <Field label="Leave type counted">
          <select className={inputClass} disabled={locked} value={form.leaveBlockType} onChange={(event) => change({ leaveBlockType: event.target.value })}>
            {form.leaveTypes.filter((t) => t.code).map((t) => <option key={t.code} value={t.code}>{t.code} · {t.name}</option>)}
          </select>
        </Field>
      </div>
      <p className="mt-3 text-[13px] text-charcoal/65">{n ? `Once a person has ${n} day${n === 1 ? '' : 's'} of ${typeName} in a month (waiting or approved), they cannot ask for any more leave that month. HR can open it for them in Leave requests. The next month starts fresh.` : 'Asking for leave never closes.'}</p>
    </Panel>
  );
}
