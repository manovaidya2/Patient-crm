import { useEffect, useState } from 'react';
import api from '../../../api/axios.js';
import { todayDay } from '../../constants.js';
import { errorText } from '../../useHr.js';
import { Empty, Loading, Notice, inputClass } from '../../components/HrUi.jsx';
import { monthLabel } from './shared.js';

// Leave balance: each leave type earns its days a year month by month (from the joining month), less what is used.
export default function LeaveBalances({ personId = '' }) {
  const thisYear = todayDay().slice(0, 4);
  const [year, setYear] = useState(thisYear);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    let live = true;
    setData(null);
    api.get('/hr/attendance/balances', { params: { year }, skipCache: true })
      .then(({ data: body }) => { if (live) { setData(body); setError(''); } })
      .catch((err) => { if (live) setError(errorText(err, 'Balances could not be loaded.')); });
    return () => { live = false; };
  }, [year]);

  if (error) return <Notice tone="error">{error}</Notice>;
  const words = query.trim().toLowerCase();
  const rows = (data?.rows || []).filter((r) => (!personId || r.id === personId || r.profileId === personId) && (!words || r.name.toLowerCase().includes(words)));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block"><span className="mb-1 block text-[12.5px] font-semibold text-charcoal">Year</span>
          <select className={`${inputClass} w-28`} value={year} onChange={(e) => setYear(e.target.value)}>
            {[Number(thisYear) + 1, Number(thisYear), Number(thisYear) - 1, Number(thisYear) - 2].map((y) => <option key={y} value={String(y)}>{y}</option>)}
          </select>
        </label>
        {!personId && <input className={`${inputClass} sm:max-w-xs`} type="search" placeholder="Search a person" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search a person" />}
      </div>
      {!data && <Loading>Loading balances...</Loading>}
      {data && (
        <>
          <p className="text-xs leading-relaxed text-charcoal/60">Earned up to {monthLabel(data.uptoMonth)}: {data.types.filter((t) => t.daysPerYear > 0).map((t) => `${t.code} ${t.daysPerYear} a year`).join(', ') || 'no type with yearly days'}, a twelfth each month from the joining month. A leave cannot be approved beyond what is left. Types with no yearly days ({data.types.filter((t) => !(t.daysPerYear > 0)).map((t) => t.code).join(', ') || 'none'}) keep no balance. The leave types are set in HR Settings.</p>
          {!rows.length ? <Empty>No one to show.</Empty> : (
            <div className="overflow-x-auto rounded-[14px] border border-[#E8DFCB] bg-white shadow-card">
              <table className="w-full min-w-[36rem] text-left text-[13px]">
                <thead className="bg-offwhite-100/80 text-[11px] font-bold uppercase tracking-wide text-charcoal/55">
                  <tr><th scope="col" className="px-3 py-2.5">Person</th>{data.types.map((t) => <th key={t.code} scope="col" className="px-3 py-2.5 text-right" title={t.name}>{t.code}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-[#F0E8D8]">
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <th scope="row" className="px-3 py-2.5 font-semibold text-charcoal">{row.name}<span className="block text-xs font-normal text-charcoal/55">{row.designation || row.department}</span></th>
                      {row.balances.map((b) => (
                        <td key={b.code} className="px-3 py-2.5 text-right tabular-nums" title={b.left === null ? `${b.used} used` : `${b.accrued} earned, ${b.used} used, ${b.pending} waiting`}>
                          {b.left === null ? <span className="text-charcoal/55">{b.used ? `${b.used} used` : '-'}</span> : (
                            <><span className={`font-bold ${b.left < 0 ? 'text-[#9F1D1D]' : b.left < 1 ? 'text-[#C2410C]' : 'text-charcoal'}`}>{b.left}</span><span className="block text-[11px] text-charcoal/50">{b.used} used{b.pending ? ` · ${b.pending} waiting` : ''}</span></>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
