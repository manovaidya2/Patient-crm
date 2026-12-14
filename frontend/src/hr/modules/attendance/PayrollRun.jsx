import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Printer } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import { formatMoney, formatStamp, todayDay } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import { errorText } from '../../useHr.js';
import { Empty, Loading, Notice, Panel, StatTile, inputClass } from '../../components/HrUi.jsx';
import { openPayslip } from './payslip.js';

const STATUS_TONE = { Draft: 'default', Verified: 'amber', Approved: 'teal', Paid: 'green' };
const ADJUST = [['bonus', 'Bonus'], ['penalty', 'Penalty'], ['advance', 'Advance rec.'], ['tds', 'TDS']];

// One month's payroll: lines worked out from salary, paid days, incentives and advances; HR types bonus, penalty,
// TDS and (if not automatic) the advance recovery while it is a draft.
export default function PayrollRun({ month: wanted, onMonth, personId = '' }) {
  const thisMonth = todayDay().slice(0, 7);
  const month = /^\d{4}-\d{2}$/.test(wanted) ? wanted : thisMonth;
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api.get(`/hr/attendance/payroll/${month}`, { skipCache: true })
    .then(({ data: body }) => { setData(body); setError(''); })
    .catch((err) => setError(errorText(err, 'Payroll could not be loaded. Check the connection and reload.'))), [month]);
  useEffect(() => { setData(null); setNotice(''); load(); }, [load]);

  const move = async (to) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const { data: body } = await api.post(`/hr/attendance/payroll/${month}/status`, { to });
      setData(body);
      setNotice({ Verified: 'Payroll verified. The HR Admin approves it next.', Approved: 'Payroll approved. The month is locked.', Paid: 'Payroll marked paid.', Draft: 'Payroll is a draft again.' }[to]);
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  const adjust = async (line, key, raw) => {
    const current = key === 'advance' ? (line.advanceManual ? String(line.advance) : '') : String(line[key] || 0);
    if (raw === current || (raw === '' && key !== 'advance' && current === '0')) return;
    const body = { bonus: line.bonus, penalty: line.penalty, tds: line.tds, advance: line.advanceManual ? line.advance : '', note: line.note, [key]: raw };
    setError('');
    try { const { data: next } = await api.put(`/hr/attendance/payroll/${month}/adjust/${line.personId}`, body); setData(next); } catch (err) { setError(`${line.name}: ${errorText(err)}`); }
  };

  const lines = (data?.lines || []).filter((l) => !personId || l.personId === personId || l.profileId === personId);
  const draft = data?.status === 'Draft';
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="block"><span className="mb-1 block text-[12.5px] font-semibold text-charcoal">Month</span>
          <input className={`${inputClass} w-44`} type="month" value={month} onChange={(e) => e.target.value && onMonth(e.target.value)} />
        </label>
        {data && (
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <Badge tone={STATUS_TONE[data.status]}>{data.status}{data.started ? '' : ' (not started)'}</Badge>
            {data.status === 'Draft' && <Button disabled={busy} onClick={() => move('Verified')}>Mark verified</Button>}
            {data.status === 'Verified' && <>
              <Button variant="outline" disabled={busy} onClick={() => move('Draft')}>Back to draft</Button>
              <Button disabled={busy || !data.canApprove} title={data.canApprove ? '' : 'Only the HR Admin or the Super Admin approves'} onClick={() => move('Approved')}>Approve</Button>
            </>}
            {data.status === 'Approved' && <>
              {data.canApprove && <Button variant="outline" disabled={busy} onClick={() => move('Draft')}>Reopen</Button>}
              <Button disabled={busy} onClick={() => move('Paid')}>Mark paid</Button>
            </>}
          </div>
        )}
      </div>
      {notice && <Notice tone="good">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && <Loading>Working out payroll...</Loading>}
      {data && (
        <>
          {data.status === 'Verified' && !data.canApprove && <Notice>Verified. The HR Admin or the Super Admin approves it next (Owner Control Room).</Notice>}
          {data.frozen && <Notice tone="warn">{data.label} is {data.status.toLowerCase()}: these figures are kept as approved and the month's attendance is locked.{data.canApprove && data.status === 'Approved' ? ' Reopen to change it.' : ''}</Notice>}
          {!data.frozen && data.warnings.noSalary > 0 && <Notice tone="warn" action={<Link to={`${HR_PAGES.payroll}?tab=salary`}><Button size="sm" variant="outline">Salary tab</Button></Link>}>{data.warnings.noSalary} {data.warnings.noSalary === 1 ? 'person has' : 'people have'} no salary set.</Notice>}
          {!data.frozen && data.warnings.unmarkedDays > 0 && <Notice tone="warn" action={<Link to={`${HR_PAGES.attendance}?tab=month&month=${month}`}><Button size="sm" variant="outline">Monthly register</Button></Link>}>{data.warnings.unmarkedDays} attendance day(s) not marked, counted as {data.rules.unmarkedDay === 'unpaid' ? 'loss of pay' : 'paid'}. Mark attendance before verifying.</Notice>}
          {data.warnings.negative > 0 && <Notice tone="error">{data.warnings.negative} net pay figure(s) are below zero. Check the deductions.</Notice>}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label="Gross earned" value={formatMoney(data.totals.earned)} hint="A day's pay cut for each day without pay" />
            <StatTile label="Incentives" value={formatMoney(data.totals.incentive)} hint="From the Incentives tab" />
            <StatTile label="Deductions" value={formatMoney(data.totals.deductions)} hint="PF, ESI, advances, penalty, TDS" />
            <StatTile label="Net payable" value={formatMoney(data.totals.net)} hint={`${data.totals.people} people`} />
          </div>
          {!lines.length ? <Empty>No one to pay in {data.label}.</Empty> : (
            <div className="overflow-x-auto rounded-[14px] border border-[#E8DFCB] bg-white shadow-card">
              <table className="w-full min-w-[60rem] text-left text-[13px]">
                <thead className="bg-offwhite-100/80 text-[11px] font-bold uppercase tracking-wide text-charcoal/55">
                  <tr>
                    <th scope="col" className="px-3 py-2.5">Person</th>
                    <th scope="col" className="px-2 py-2.5 text-right">Paid days</th>
                    <th scope="col" className="px-2 py-2.5 text-right">LOP</th>
                    <th scope="col" className="px-2 py-2.5 text-right">Earned</th>
                    <th scope="col" className="px-2 py-2.5 text-right">Incentive</th>
                    {ADJUST.map(([key, label]) => <th key={key} scope="col" className="px-2 py-2.5 text-right">{label}</th>)}
                    <th scope="col" className="px-2 py-2.5 text-right">PF / ESI</th>
                    <th scope="col" className="px-2 py-2.5 text-right">Net</th>
                    <th scope="col" className="px-2 py-2.5"><span className="sr-only">Payslip</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0E8D8]">
                  {lines.map((line) => (
                    <tr key={line.personId}>
                      <th scope="row" className="px-3 py-2 font-semibold text-charcoal">{line.name}
                        <span className="block text-xs font-normal text-charcoal/55">{line.missing ? <span className="text-[#C2410C]">No salary set</span> : `${formatMoney(line.gross)} a month${line.perDay ? ` · ${formatMoney(Math.round(line.perDay))} a day (÷ ${line.monthDays})` : ''}`}{line.payChangeFrom ? ' · before the raise' : ''}</span>
                      </th>
                      <td className="px-2 text-right tabular-nums">{line.attendance.paid}<span className="block text-[11px] text-charcoal/45">of {line.attendance.dim}</span></td>
                      <td className={`px-2 text-right tabular-nums ${line.attendance.lop ? 'text-[#9F1D1D]' : 'text-charcoal/45'}`} title={`Absent ${line.attendance.counts.A}, unpaid leave ${line.attendance.counts.U}, half days ${line.attendance.counts.H} (${line.attendance.halfFree || 0} free${line.attendance.halfOnLeave ? `, ${line.attendance.halfOnLeave} from leave` : ''}), short leaves ${line.attendance.counts.L} (${line.attendance.shortFree || 0} free, cut ${line.attendance.shortCut || 0} day)`}>{line.attendance.lop}{(line.attendance.shortCut > 0 || line.attendance.counts.H > 0) && <span className="block text-[10.5px] text-charcoal/45">{[line.attendance.counts.H ? `${line.attendance.counts.H} half` : '', line.attendance.counts.L ? `${line.attendance.counts.L} short` : ''].filter(Boolean).join(', ')}</span>}</td>
                      <td className="px-2 text-right tabular-nums">{formatMoney(line.earned)}</td>
                      <td className="px-2 text-right tabular-nums">{formatMoney(line.incentive)}</td>
                      {ADJUST.map(([key]) => (
                        <td key={key} className="px-1 py-1.5 text-right">
                          {draft ? (
                            <input aria-label={`${key} for ${line.name}`} type="number" min={0} inputMode="numeric" className={`${inputClass} w-24 !px-2 text-right`}
                              key={`${key}-${line.personId}-${line[key]}-${line.advanceManual}`}
                              defaultValue={key === 'advance' ? (line.advanceManual ? line.advance : '') : (line[key] || '')}
                              placeholder={key === 'advance' ? String(line.advanceAuto || 0) : '0'}
                              onBlur={(e) => adjust(line, key, e.target.value)} />
                          ) : <span className="tabular-nums">{formatMoney(line[key])}</span>}
                        </td>
                      ))}
                      <td className="px-2 text-right tabular-nums text-charcoal/70">{line.pf || line.esi ? `${formatMoney(line.pf)} / ${formatMoney(line.esi)}` : '-'}</td>
                      <td className={`px-2 text-right font-bold tabular-nums ${line.net < 0 ? 'text-[#9F1D1D]' : 'text-charcoal'}`}>{formatMoney(line.net)}</td>
                      <td className="px-2"><Button size="sm" variant="outline" onClick={() => { if (!openPayslip(line, data)) setError('The payslip window was blocked. Allow pop-ups for this site.'); }}><Printer size={13} />Payslip</Button></td>
                    </tr>
                  ))}
                </tbody>
                {!personId && (
                  <tfoot className="bg-offwhite-100/70 font-bold">
                    <tr>
                      <th scope="row" className="px-3 py-2.5 text-left">Total</th><td /><td />
                      <td className="px-2 text-right tabular-nums">{formatMoney(data.totals.earned)}</td>
                      <td className="px-2 text-right tabular-nums">{formatMoney(data.totals.incentive)}</td>
                      {ADJUST.map(([key]) => <td key={key} className="px-2 text-right tabular-nums">{formatMoney(data.totals[key])}</td>)}
                      <td className="px-2 text-right tabular-nums">{formatMoney(data.totals.pf + data.totals.esi)}</td>
                      <td className="px-2 text-right tabular-nums">{formatMoney(data.totals.net)}</td><td />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
          <p className="text-xs leading-relaxed text-charcoal/55">
            Earned = monthly salary × paid days ÷ days in the month. Net = earned + incentive + bonus − PF − ESI − advance recovery − penalty − TDS.
            The advance recovery is automatic (the monthly amount, up to what is still owed) unless typed. PF is {data.rules.pfOn ? `on (${data.rules.pfRate}% of basic)` : 'off'}, ESI is {data.rules.esiOn ? `on (${data.rules.esiRate}% up to ₹${Number(data.rules.esiCeiling).toLocaleString('en-IN')} gross)` : 'off'}: set them in HR Settings after confirming rates with the accountant.
            {data.lines.some((l) => l.payChangeFrom) ? ' A raise approved for a later month is not paid yet: this month uses the salary before it.' : ''}
          </p>
          {data.history.length > 0 && (
            <Panel title="History">
              <ol className="space-y-1.5 text-[13px]">
                {[...data.history].reverse().map((h, i) => <li key={`${h.at}-${i}`} className="text-charcoal/75"><strong className="text-charcoal">{h.from} → {h.to}</strong> by {h.byName || 'someone'}, {formatStamp(h.at)}{h.note ? ` · ${h.note}` : ''}</li>)}
              </ol>
            </Panel>
          )}
        </>
      )}
    </div>
  );
}
