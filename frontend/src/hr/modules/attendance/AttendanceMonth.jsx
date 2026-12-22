import { useCallback, useEffect, useState } from 'react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { codeLetter, formatDay, todayDay } from '../../constants.js';
import { errorText } from '../../useHr.js';
import { Empty, Field, Loading, Notice, inputClass } from '../../components/HrUi.jsx';
import { AWAY_CODES, CODE_STYLE, codeName, hoursText } from './shared.js';
import StatusSelect, { leaveOf, statusValue } from './StatusSelect.jsx';

// The monthly register: a code per person per day (click a day to change it), with paid and loss-of-pay days.
export default function AttendanceMonth({ personId = '' }) {
  const today = todayDay();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [edit, setEdit] = useState(null); // { row, cell, status, picked, inTime, lunchOut, lunchIn, teaOut, teaIn, outTime, reason, note }
  const [busy, setBusy] = useState(false);
  const [editError, setEditError] = useState('');

  const load = useCallback(() => api.get('/hr/attendance/month', { params: { month }, skipCache: true })
    .then(({ data: body }) => { setData(body); setError(''); })
    .catch((err) => setError(errorText(err, 'The month could not be loaded. Check the connection and reload.'))), [month]);
  useEffect(() => { setData(null); load(); }, [load]);

  const openCell = (row, cell) => {
    if (cell.out || cell.day > today || data.frozen || cell.leaveLong) return;
    setEditError('');
    setEdit({ row, cell, status: cell.auto ? '' : statusValue(cell), picked: false, inTime: cell.inTime, lunchOut: cell.lunchOut, lunchIn: cell.lunchIn, teaOut: cell.teaOut || '', teaIn: cell.teaIn || '', outTime: cell.outTime, reason: cell.regularised || '', note: '' });
  };
  // A status chosen by hand on a day with times goes over the attendance rules: it needs a reason.
  const leave = edit ? leaveOf(edit.status) : null;
  const byHand = Boolean(edit && !leave && edit.status && !AWAY_CODES.includes(edit.status) && edit.inTime && (edit.picked || edit.cell.regularised));
  const save = async (event) => {
    event.preventDefault();
    const times = { inTime: edit.inTime, lunchOut: edit.lunchOut, lunchIn: edit.lunchIn, teaOut: edit.teaOut, teaIn: edit.teaIn, outTime: edit.outTime };
    let body;
    if (leave) body = { ...leave, ...(leave.halfDay ? times : {}), note: edit.note };
    else if (AWAY_CODES.includes(edit.status)) body = { code: edit.status, note: edit.note, dropLeave: true };
    else if (byHand) body = { ...times, code: edit.status, regularise: edit.reason.trim(), note: edit.note, dropLeave: true };
    else if (edit.inTime) body = { ...times, note: edit.note, dropLeave: true };
    else body = { code: edit.status, note: edit.note, dropLeave: true };
    setBusy(true); setEditError('');
    try {
      await api.put(`/hr/attendance/day/${edit.row.id}`, { date: edit.cell.day, ...body });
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
          {['P', 'L', 'H', 'A', 'V', 'U', 'W', 'O'].map((c) => <span key={c} className={`rounded px-1.5 py-0.5 font-bold ${CODE_STYLE[c]}`}>{codeLetter(c)} {codeName(c)}</span>)}
          <span className="rounded bg-white px-1.5 py-0.5 font-bold text-charcoal/40 ring-1 ring-cardline">· Not marked</span>
          <span className="rounded bg-white px-1.5 py-0.5 font-bold text-[#9F1D1D] ring-2 ring-[#C0392B]">Red outline: worked under a full day</span>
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
                        <button type="button" onClick={() => openCell(row, cell)} disabled={cell.day > today || data.frozen || cell.leaveLong}
                          title={`${formatDay(cell.day)}: ${cell.code ? cell.leaveName || codeName(cell.code) : 'Not marked'}${cell.auto && cell.code ? ' (automatic)' : ''}${cell.half ? ', half day' : ''}${cell.inTime ? `, in ${cell.inTime}` : ''}${cell.outTime ? `, out ${cell.outTime}` : ''}${cell.workMinutes != null ? `, worked ${hoursText(cell.workMinutes)}` : ''}${cell.regularised ? `. Set by hand: ${cell.regularised}` : cell.ruleNote ? `. ${cell.ruleNote}` : ''}${cell.leaveLong ? '. Part of a longer leave: change it in Leave requests' : ''}`}
                          className={`h-6 w-6 rounded text-[11px] font-bold ${cell.code ? CODE_STYLE[cell.code] : 'text-charcoal/30'} ${cell.auto && cell.code ? 'opacity-70' : ''} ${cell.flags?.includes('short_hours') ? 'ring-2 ring-[#C0392B]' : ''} enabled:hover:ring-2 enabled:hover:ring-sage/40 disabled:cursor-default`}>
                          {codeLetter(cell.code) || (cell.day > today ? '' : '·')}{cell.half ? '½' : ''}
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
      {data && <p className="text-xs leading-relaxed text-charcoal/55">Paid days = present + short-leave days + half days + paid leave + weekly offs + holidays, with unmarked days counted as HR Settings says. The first short leaves and half days of a month are free (HR Settings); after those a short leave cuts a part of a day (HR Settings, a quarter as set now) and a half day cuts half a day, unless the half was taken from a leave balance. Days still to come are counted as paid. S = Short leave. Click a day to change it or to give leave; a day inside a longer leave is changed in Leave requests.</p>}

      <Modal open={Boolean(edit)} onClose={() => !busy && setEdit(null)} title={edit ? `${edit.row.name}, ${formatDay(edit.cell.day, { weekday: 'short', day: 'numeric', month: 'short' })}` : ''}>
        {edit && (
          <form onSubmit={save} className="space-y-4">
            <Field label="Status" hint="Leave is chosen by its type: it becomes an approved leave and comes off the balance. With a start time and no status chosen, the attendance rules decide.">
              <StatusSelect value={edit.status} leaveTypes={data.leaveTypes} emptyLabel={edit.cell.auto && edit.cell.code ? `${codeName(edit.cell.code)} (automatic)` : edit.inTime ? 'As the rules say' : 'Not marked'} onChange={(value) => setEdit({ ...edit, status: value, picked: true })} />
            </Field>
            {!(leave && !leave.halfDay) && !AWAY_CODES.includes(edit.status) && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <Field label="Start"><input className={inputClass} type="time" value={edit.inTime} onChange={(e) => setEdit({ ...edit, inTime: e.target.value })} /></Field>
                <Field label="Lunch out"><input className={inputClass} type="time" value={edit.lunchOut} onChange={(e) => setEdit({ ...edit, lunchOut: e.target.value })} /></Field>
                <Field label="Lunch in"><input className={inputClass} type="time" value={edit.lunchIn} onChange={(e) => setEdit({ ...edit, lunchIn: e.target.value })} /></Field>
                <Field label="Tea out"><input className={inputClass} type="time" value={edit.teaOut} onChange={(e) => setEdit({ ...edit, teaOut: e.target.value })} /></Field>
                <Field label="Tea in"><input className={inputClass} type="time" value={edit.teaIn} onChange={(e) => setEdit({ ...edit, teaIn: e.target.value })} /></Field>
                <Field label="End"><input className={inputClass} type="time" value={edit.outTime} onChange={(e) => setEdit({ ...edit, outTime: e.target.value })} /></Field>
              </div>
            )}
            {edit.cell.ruleNote && !leave && <p className="text-xs text-charcoal/60">By the rules: {edit.cell.ruleNote}</p>}
            {byHand && <Field label="Reason for setting the status by hand" required hint="This day has times, so the rules decide its status. Your reason is kept with your name."><input className={inputClass} required minLength={5} maxLength={300} value={edit.reason} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} /></Field>}
            <Field label="Note"><input className={inputClass} maxLength={300} value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} placeholder={leave ? 'Reason of the leave (optional)' : 'Why it was changed (optional)'} /></Field>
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
