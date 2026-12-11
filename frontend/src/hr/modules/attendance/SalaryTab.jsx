import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import { formatDay, formatMoney } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import usePeople from '../../usePeople.js';
import { errorText } from '../../useHr.js';
import { Empty, Loading, Notice, inputClass } from '../../components/HrUi.jsx';

const PARTS = [['basic', 'Basic'], ['hra', 'HRA'], ['allowance', 'Other allowances']];
const grossOf = (pay) => (Number(pay.basic) || 0) + (Number(pay.hra) || 0) + (Number(pay.allowance) || 0);

// Monthly salary of each person: basic, HRA and other allowances. A first salary is set here; a raise goes through
// Performance & Growth (proposed, then approved by the HR Admin); here its split can be changed without changing
// the total.
export default function SalaryTab({ personId = '' }) {
  const { people, loaded } = usePeople();
  const [draft, setDraft] = useState({});
  const [saved, setSaved] = useState({}); // id -> pay after a save here
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => { setDraft({}); }, [loaded]);
  // Each person's last approved raise (Performance & Growth), by HR record id.
  const [lastRaise, setLastRaise] = useState({});
  useEffect(() => { let live = true; api.get('/hr/joining/performance/last-increments', { skipCache: true }).then(({ data }) => { if (live) setLastRaise(data.last || {}); }).catch(() => {}); return () => { live = false; }; }, []);

  if (!loaded) return <Loading>Loading salaries...</Loading>;
  const words = query.trim().toLowerCase();
  const rows = people.filter((p) => (!personId || p.id === personId || p.profileId === personId) && (!words || p.name.toLowerCase().includes(words)));
  const payOf = (p) => saved[p.id] || p.pay || {};

  const save = async (p) => {
    const before = payOf(p);
    const next = { ...before, ...draft[p.id] };
    const parts = Object.fromEntries(PARTS.map(([key]) => [key, Math.round(Number(next[key]) || 0)]));
    const total = grossOf(parts);
    const had = grossOf(before) || Number(before.ctc) || 0;
    setError(''); setNotice('');
    if (had && total !== had) { setError(`${p.name}: the total changes from ${formatMoney(had)} to ${formatMoney(total)}. A raise or cut goes through Performance & Growth (the HR Admin approves it). Here only the split can change.`); return; }
    if (!total) { setError(`${p.name}: enter the salary.`); return; }
    setBusy(p.id);
    try {
      const pay = { ...parts, ctc: Number(before.ctc) || total };
      await api.patch(`/hr/employees/${p.id}`, { pay });
      setSaved((s) => ({ ...s, [p.id]: pay }));
      setDraft((d) => { const copy = { ...d }; delete copy[p.id]; return copy; });
      setNotice(`${p.name}: salary saved.`);
    } catch (err) { setError(`${p.name}: ${errorText(err)}`); } finally { setBusy(''); }
  };

  return (
    <div className="space-y-4">
      <Notice>A first salary is set here. A raise or a cut is proposed in <Link className="font-semibold underline" to={`${HR_PAGES.performance}`}>Performance &amp; Growth</Link> and the HR Admin approves it; here only the split of the same total can change.</Notice>
      {notice && <Notice tone="good">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {!personId && <input className={`${inputClass} sm:max-w-xs`} type="search" placeholder="Search a person" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search a person" />}
      {!rows.length ? <Empty>No one to show.</Empty> : (
        <div className="overflow-x-auto rounded-[14px] border border-[#E8DFCB] bg-white shadow-card">
          <table className="w-full min-w-[44rem] text-left text-[13px]">
            <thead className="bg-offwhite-100/80 text-[11px] font-bold uppercase tracking-wide text-charcoal/55">
              <tr><th scope="col" className="px-3 py-2.5">Person</th>{PARTS.map(([key, label]) => <th key={key} scope="col" className="px-2 py-2.5 text-right">{label}</th>)}<th scope="col" className="px-2 py-2.5 text-right">Gross a month</th><th scope="col" className="px-2 py-2.5">Last increment</th><th scope="col" className="px-2 py-2.5"><span className="sr-only">Save</span></th></tr>
            </thead>
            <tbody className="divide-y divide-[#F0E8D8]">
              {rows.map((p) => {
                const pay = payOf(p);
                const values = { ...pay, ...draft[p.id] };
                const changed = Boolean(draft[p.id]);
                const total = grossOf(values);
                return (
                  <tr key={p.id}>
                    <th scope="row" className="px-3 py-2 font-semibold text-charcoal">{p.name}<span className="block text-xs font-normal text-charcoal/55">{p.designation || p.department}{pay.ctc ? ` · CTC ${formatMoney(pay.ctc)}` : ''}</span></th>
                    {PARTS.map(([key, label]) => (
                      <td key={key} className="px-1 py-1.5 text-right">
                        <input aria-label={`${label} of ${p.name}`} type="number" min={0} inputMode="numeric" className={`${inputClass} w-28 !px-2 text-right`} value={values[key] || ''} placeholder="0"
                          onChange={(e) => setDraft((d) => ({ ...d, [p.id]: { ...d[p.id], [key]: e.target.value } }))} />
                      </td>
                    ))}
                    <td className={`px-2 text-right font-bold tabular-nums ${total ? 'text-charcoal' : 'text-[#C2410C]'}`}>{total ? formatMoney(total) : pay.ctc ? `CTC ${formatMoney(pay.ctc)}` : 'Not set'}</td>
                    <td className="px-2 text-xs text-charcoal/65">{lastRaise[p.profileId] ? <>{formatDay(lastRaise[p.profileId].effectiveFrom)}<span className="block text-charcoal/50">{formatMoney(lastRaise[p.profileId].fromCtc)} → {formatMoney(lastRaise[p.profileId].toCtc)}</span></> : '—'}</td>
                    <td className="px-2">{changed && <Button size="sm" disabled={busy === p.id} onClick={() => save(p)}>{busy === p.id ? 'Saving...' : 'Save'}</Button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-charcoal/55">When only the CTC is filled (from an offer), payroll uses it as the monthly gross. Split it into basic, HRA and allowances here for PF and the payslip.</p>
    </div>
  );
}
