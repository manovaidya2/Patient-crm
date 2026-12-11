import { useCallback, useEffect, useState } from 'react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { formatDay, todayDay } from '../../constants.js';
import { errorText } from '../../useHr.js';
import { Empty, Field, Loading, Notice, inputClass } from '../../components/HrUi.jsx';
import { CODE_STYLE, HAND_CODES, codeName } from './shared.js';

// The monthly register: a code per person per day (click a day to change it), with paid and loss-of-pay days.
export default function AttendanceMonth({ personId = '' }) {
  const today = todayDay();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [edit, setEdit] = useState(null); // { row, cell, code, inTime, outTime, note }
  const [busy, setBusy] = useState(false);
  const [editError, setEditError] = useState('');

  const load = useCallback(() => api.get('/hr/attendance/month', { params: { month }, skipCache: true })
    .then(({ data: body }) => { setData(body); setError(''); })
    .catch((err) => setError(errorText(err, 'The month could not be loaded. Check the connection and reload.'))), [month]);
  useEffect(() => { setData(null); load(); }, [load]);

  const openCell = (row, cell) => {
    if (cell.out || cell.day > today || data.frozen || cell.leave) return;
    setEditError('');
    setEdit({ row, cell, code: cell.auto ? '' : cell.code, inTime: cell.inTime, outTime: cell.outTime, note: '' });
  };
  const save = async (event) => {
    event.preventDefault();
    setBusy(true); setEditError('');
    try {
      await api.put(`/hr/attendance/day/${edit.row.id}`, { date: edit.cell.day, code: edit.code, inTime: edit.inTime, outTime: edit.outTime, note: edit.note });
      setEdit(null);
      await load();
    } catch (err) { setEditError(errorText(err)); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="mb-1 block text-[12.5px] font-semibold text-charcoal">Month</span>
          <input className={`${inputClass} w-44`} type="month" max={today.slice(0, 7)} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        </label>
        <p className="flex flex-wrap gap-1.5 text-[11px] text-charcoal/65" aria-label="Legend">
          {['P', 'L', 'H', 'A', 'V', 'U', 'W', 'O'].map((c) => <span key={c} className={`rounded px-1.5 py-0.5 font-bold ${CODE_STYLE[c]}`}>{c} {codeName(c)}</span>)}
          <span className="rounded bg-white px-1.5 py-0.5 font-bold text-charcoal/40 ring-1 ring-cardline">· Not marked</span>
        </p>
      </div>
      {data?.frozen && <Notice tone="warn">Payroll for {data.label} is approved: this month is locked.</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && <Loading>Loading the month...</Loading>}
      {data && !data.rows.filter((r) => !personId || r.id === personId || r.profileId === personId).length && <Empty>No one was working in {data.label}.</Empty>}
      {data && data.rows.filter((r) => !personId || r.id === personId || r.profileId === personId).length > 0 && (
        <div className="overflow-x-auto rounded-[14px] border border-[#E8DFCB] bg-white shadow-card">
          <table className="text-center text-[11px]">
            <thead className="bg-offwhite-100/80 text-charcoal/55">
              <tr>
                <th scope="col" className="sticky left-0 z-10 min-w-[10rem] bg-[#FBF7ED] px-3 py-2 text-left text-[11px] font-bold uppercase tracking-wide">Person</th>
                {data.days.map((day) => <th key={day} scope="col" className={`w-7 px-0.5 py-2 font-semibold ${day === today ? 'text-teal-800' : ''}`} title={formatDay(day, { weekday: 'long', day: 'numeric', month: 'short' })}>{Number(day.slice(8))}<span className="block text-[9px] font-normal">{formatDay(day, { weekday: 'narrow' })}</span></th>)}
                <th scope="col" className="px-2 py-2 font-bold uppercase">Paid</th>
                <th scope="col" className="px-2 py-2 font-bold uppercase">LOP</th>
                <th scope="col" className="px-2 py-2 font-bold uppercase">Att.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0E8D8]">
              {data.rows.filter((r) => !personId || r.id === personId || r.profileId === personId).map((row) => (
                <tr key={row.id}>
                  <th scope="row" className="sticky left-0 z-10 max-w-[12rem] truncate bg-white px-3 py-1.5 text-left text-[12.5px] font-semibold text-charcoal">{row.name}</th>
                  {row.cells.map((cell) => (
                    <td key={cell.day} className="px-0.5 py-1">
                      {cell.out ? <span className="text-charcoal/20">-</span> : (
                        <button type="button" onClick={() => openCell(row, cell)} disabled={cell.day > today || data.frozen || cell.leave}
                          title={`${formatDay(cell.day)}: ${cell.code ? codeName(cell.code) : 'Not marked'}${cell.auto && cell.code ? ' (automatic)' : ''}${cell.half ? ', half day' : ''}${cell.inTime ? `, in ${cell.inTime}` : ''}${cell.outTime ? `, out ${cell.outTime}` : ''}`}
                          className={`h-6 w-6 rounded text-[11px] font-bold ${cell.code ? CODE_STYLE[cell.code] : 'text-charcoal/30'} ${cell.auto && cell.code ? 'opacity-70' : ''} enabled:hover:ring-2 enabled:hover:ring-sage/40 disabled:cursor-default`}>
                          {cell.code || (cell.day > today ? '' : '·')}{cell.half ? '½' : ''}
                        </button>
                      )}
                    </td>
                  ))}
                  <td className="px-2 font-semibold tabular-nums text-charcoal">{row.summary.paid}</td>
                  <td className={`px-2 font-semibold tabular-nums ${row.summary.lop ? 'text-[#9F1D1D]' : 'text-charcoal/50'}`}>{row.summary.lop}</td>
                  <td className="px-2 tabular-nums text-charcoal/70">{row.summary.attPct === null ? '-' : `${row.summary.attPct}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <p className="text-xs leading-relaxed text-charcoal/55">Paid days = present + late + half of half days + paid leave + weekly offs + holidays, less half a day for every few late marks (HR Settings), with unmarked days counted as HR Settings says. Days still to come are counted as paid. Click a day to change it; leave days change through Leave requests.</p>}

      <Modal open={Boolean(edit)} onClose={() => !busy && setEdit(null)} title={edit ? `${edit.row.name}, ${formatDay(edit.cell.day, { weekday: 'short', day: 'numeric', month: 'short' })}` : ''}>
        {edit && (
          <form onSubmit={save} className="space-y-4">
            <Field label="Status">
              <select className={inputClass} value={edit.code} onChange={(e) => setEdit({ ...edit, code: e.target.value })}>
                <option value="">{edit.cell.auto && edit.cell.code ? `${codeName(edit.cell.code)} (automatic)` : 'Not marked'}</option>
                {HAND_CODES.map((c) => <option key={c} value={c}>{c} · {codeName(c)}</option>)}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Start time" hint="Sets Present or Late"><input className={inputClass} type="time" value={edit.inTime} onChange={(e) => setEdit({ ...edit, inTime: e.target.value })} /></Field>
              <Field label="End time"><input className={inputClass} type="time" value={edit.outTime} onChange={(e) => setEdit({ ...edit, outTime: e.target.value })} /></Field>
            </div>
            <Field label="Note"><input className={inputClass} maxLength={300} value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} placeholder="Why it was changed (optional)" /></Field>
            {editError && <Notice tone="error">{editError}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => setEdit(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save'}</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
