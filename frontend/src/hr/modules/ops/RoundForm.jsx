import { useEffect, useState } from 'react';
import { Plus, Timer } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import PersonSelect from '../../components/PersonSelect.jsx';
import { errorText } from '../../useHr.js';
import { Field, Notice, Panel, inputClass } from '../../components/HrUi.jsx';

const blankCheck = (question, person = '') => ({ person, question, answer: '', match: '' });

// Walking a floor round: every area OK or Issue, at least one live question to a member of staff. The server keeps
// the real start and save time; a round cannot be saved in under 3 minutes.
export default function RoundForm({ round, areas, askNext, defaultQuestion, onDone }) {
  const [rows, setRows] = useState(() => areas.map((area) => ({ area, status: '', what: '', responsible: '', fixBy: '' })));
  const [checks, setChecks] = useState(() => [blankCheck(defaultQuestion, askNext[0]?.id || '')]);
  const [elapsed, setElapsed] = useState(round.minutes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const started = new Date(round.startedAt).getTime();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 60000)), 15000);
    return () => window.clearInterval(timer);
  }, [round.startedAt]);
  const setRow = (index, patch) => setRows(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  const setCheck = (index, patch) => setChecks(checks.map((c, i) => (i === index ? { ...c, ...patch } : c)));

  const save = async () => {
    setBusy(true); setError('');
    try {
      const { data } = await api.post(`/hr/ops/rounds/${round.id}/save`, { areas: rows, checks });
      onDone(`Round saved at ${data.time}.`);
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  const cancel = async () => {
    if (!window.confirm('Cancel this round? Nothing of it is saved.')) return;
    setBusy(true);
    try { await api.post(`/hr/ops/rounds/${round.id}/cancel`); onDone('Round cancelled.'); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };

  return (
    <Panel title={`Floor round started ${new Date(round.startedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`}
      hint="Walk every area. Mark each one. Ask at least one employee a live question. The real time is recorded and cannot be edited."
      action={<span className="inline-flex items-center gap-1.5 rounded-full bg-[#FBF3E2] px-2.5 py-1 text-xs font-bold text-[#6B4E16]"><Timer size={13} aria-hidden="true" />{elapsed} min</span>}>
      <div className="space-y-5">
        <ul className="divide-y divide-[#F0E8D8]">
          {rows.map((row, index) => (
            <li key={row.area} className="py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 text-[13.5px] font-semibold text-charcoal">{row.area}</span>
                <div className="flex gap-1.5" role="radiogroup" aria-label={row.area}>
                  {[['ok', 'OK'], ['issue', 'Issue']].map(([key, label]) => (
                    <button key={key} type="button" role="radio" aria-checked={row.status === key} onClick={() => setRow(index, { status: key })}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${row.status === key ? (key === 'ok' ? 'border-[#2F7D55] bg-[#2F7D55] text-white' : 'border-[#C2410C] bg-[#C2410C] text-white') : 'border-cardline bg-white text-charcoal/70'}`}>{label}</button>
                  ))}
                </div>
              </div>
              {row.status === 'issue' && (
                <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_8rem]">
                  <Field label="What is wrong"><input className={inputClass} maxLength={500} value={row.what} onChange={(event) => setRow(index, { what: event.target.value })} placeholder="At least 8 characters" /></Field>
                  <Field label="Responsible"><PersonSelect value={row.responsible} onChange={(value) => setRow(index, { responsible: value })} /></Field>
                  <Field label="Fix by"><input className={inputClass} type="time" value={row.fixBy} onChange={(event) => setRow(index, { fixBy: event.target.value })} /></Field>
                </div>
              )}
            </li>
          ))}
        </ul>

        <div className="rounded-xl border border-[#E8DFCB] bg-offwhite-100/60 p-3">
          <p className="text-sm font-bold text-charcoal">Ask staff live</p>
          <p className="mt-0.5 text-xs text-charcoal/60">Go up to someone and ask what they are doing.{askNext.length > 0 && ` Not asked for the longest: ${askNext.map((p) => p.name).join(', ')}.`}</p>
          <div className="mt-3 space-y-3">
            {checks.map((check, index) => (
              <div key={index} className="grid gap-2 rounded-lg bg-white p-2.5 sm:grid-cols-2">
                <Field label="Employee"><PersonSelect value={check.person} onChange={(value) => setCheck(index, { person: value })} /></Field>
                <Field label="Matched what you saw?">
                  <select className={inputClass} value={check.match} onChange={(event) => setCheck(index, { match: event.target.value })}>
                    <option value="">Choose</option><option value="yes">Yes, matched</option><option value="partly">Partly</option><option value="no">No, did not match</option>
                  </select>
                </Field>
                <Field label="Question you asked" className="sm:col-span-2"><input className={inputClass} maxLength={300} value={check.question} onChange={(event) => setCheck(index, { question: event.target.value })} /></Field>
                <Field label="What they answered" className="sm:col-span-2"><input className={inputClass} maxLength={500} value={check.answer} onChange={(event) => setCheck(index, { answer: event.target.value })} placeholder="At least 10 characters" /></Field>
              </div>
            ))}
          </div>
          <Button size="sm" variant="outline" className="mt-3" onClick={() => setChecks([...checks, blankCheck(defaultQuestion, askNext[checks.length]?.id || '')])}><Plus size={13} />Ask one more</Button>
        </div>

        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex flex-wrap justify-end gap-2 border-t border-cardline pt-4">
          <Button variant="outline" onClick={cancel} disabled={busy}>Cancel this round</Button>
          <Button onClick={save} disabled={busy}>{busy ? 'Saving...' : 'Save round'}</Button>
        </div>
      </div>
    </Panel>
  );
}
