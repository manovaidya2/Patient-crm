import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import api from '../../../api/axios.js';
import Badge from '../../../components/ui/Badge.jsx';
import Button from '../../../components/ui/Button.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { errorText } from '../../useHr.js';
import { HR_PAGES } from '../../nav.js';
import { Empty, Field, Loading, Notice, Panel, inputClass } from '../../components/HrUi.jsx';

const blank = { text: '', competency: 'Role fit', mustAsk: false, weight: 1, good: '', flag: '', probeLow: '', probeHigh: '' };

function QuestionForm({ bank, title, question, onClose, onSaved }) {
  const editing = Boolean(question);
  const [form, setForm] = useState(editing ? { text: question.text, competency: question.competency, mustAsk: question.mustAsk, weight: question.weight, good: question.good, flag: question.flag, probeLow: question.probeLow, probeHigh: question.probeHigh } : blank);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const body = { ...form, mustAsk: form.mustAsk === true || form.mustAsk === 'true' };
      const { data } = editing ? await api.patch(`/hr/interviews/kits/questions/${question.id}`, body) : await api.post('/hr/interviews/kits/questions', { ...body, bank });
      onSaved(data.banks);
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={() => !busy && onClose()} title={editing ? 'Edit question' : `Add question: ${title}`} className="max-w-xl">
      <form onSubmit={submit} className="space-y-3.5">
        <Field label="Question" required><textarea className={`${inputClass} min-h-[72px]`} required maxLength={600} value={form.text} onChange={set('text')} autoFocus /></Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Competency (what it tests)"><input className={inputClass} maxLength={60} value={form.competency} onChange={set('competency')} /></Field>
          <Field label="Must ask?">
            <select className={inputClass} value={String(form.mustAsk)} onChange={(event) => setForm((prev) => ({ ...prev, mustAsk: event.target.value === 'true' }))}>
              <option value="false">No</option><option value="true">Yes: a rating of 1 or 2 stops Advance</option>
            </select>
          </Field>
          <Field label="Weight" hint="1 normal, 2 double"><input className={inputClass} type="number" min={0.5} max={5} step={0.5} value={form.weight} onChange={set('weight')} /></Field>
        </div>
        <Field label="Good answer looks like"><textarea className={`${inputClass} min-h-[52px]`} maxLength={400} value={form.good} onChange={set('good')} /></Field>
        <Field label="Red flag"><textarea className={`${inputClass} min-h-[52px]`} maxLength={400} value={form.flag} onChange={set('flag')} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Ask next if the answer is weak"><textarea className={`${inputClass} min-h-[52px]`} maxLength={400} value={form.probeLow} onChange={set('probeLow')} /></Field>
          <Field label="Ask next if the answer is strong"><textarea className={`${inputClass} min-h-[52px]`} maxLength={400} value={form.probeHigh} onChange={set('probeHigh')} /></Field>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-2 border-t border-cardline pt-4">
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Saving...' : editing ? 'Save' : 'Add question'}</Button>
        </div>
      </form>
    </Modal>
  );
}

// Interview kits: the common questions (every position) and one set per position. Edited by the HR Admin and the
// Super Admin; everyone else reads them.
export default function KitsTab({ rules }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('common');
  const [form, setForm] = useState(null); // { bank, title, question? }
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api.get('/hr/interviews/kits', { skipCache: true })
      .then(({ data: body }) => { if (live) setData(body); })
      .catch((err) => { if (live) setError(errorText(err, 'The interview kits could not be loaded.')); });
    return () => { live = false; };
  }, []);

  if (error && !data) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading>Loading the interview kits...</Loading>;
  const { banks, titles, families, canEdit } = data;
  const setBanks = (next) => setData((prev) => ({ ...prev, banks: next }));
  const act = async (request) => {
    setBusy(true); setError('');
    try { const { data: body } = await request(); setBanks(body.banks); return true; } catch (err) { setError(errorText(err)); return false; } finally { setBusy(false); }
  };
  const list = [{ key: 'common', name: 'Common (every position)', count: (banks.r1?.length || 0) + (banks.fin?.length || 0) }, ...families.map((f) => ({ key: f.key, name: f.name, count: banks[f.key]?.length || 0 }))];

  const block = (bank, title, sub) => {
    const questions = banks[bank] || [];
    return (
      <Panel key={bank} title={title} hint={`${sub} · ${questions.length} questions · ${questions.filter((q) => q.mustAsk).length} must ask`}
        action={canEdit && <Button size="sm" onClick={() => setForm({ bank, title })}><Plus size={13} />Add question</Button>}>
        {questions.length === 0 && <Empty>No questions in this kit yet.{canEdit ? ' Add the questions for this position.' : ''}</Empty>}
        <ol className="divide-y divide-dashed divide-[#E8DFCB]">
          {questions.map((q, index) => (
            <li key={q.id} className="flex items-start gap-3 py-2.5">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#F3EEE2] text-[11px] font-bold text-charcoal/70">{index + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-semibold leading-snug text-charcoal">{q.text}</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <Badge tone="teal">{q.competency}</Badge>
                  {q.mustAsk && <Badge tone="danger">Must ask</Badge>}
                  {q.weight !== 1 && <Badge tone="default">Weight {q.weight}</Badge>}
                </div>
                {(q.good || q.flag) && (
                  <details className="mt-1.5 text-[12.5px]">
                    <summary className="cursor-pointer font-semibold text-sage">Answer guide</summary>
                    <div className="mt-1 space-y-0.5 text-charcoal/70">
                      {q.good && <p><b className="text-[#1F6B41]">Good:</b> {q.good}</p>}
                      {q.flag && <p><b className="text-[#9F1D1D]">Red flag:</b> {q.flag}</p>}
                      {q.probeLow && <p><b>If weak, ask:</b> {q.probeLow}</p>}
                      {q.probeHigh && <p><b>If strong, ask:</b> {q.probeHigh}</p>}
                    </div>
                  </details>
                )}
              </div>
              {canEdit && (
                <div className="flex shrink-0 gap-1">
                  <button type="button" className="rounded-md border border-cardline p-1.5 text-charcoal/70 hover:bg-offwhite-200 disabled:opacity-30" disabled={busy || index === 0} onClick={() => act(() => api.post(`/hr/interviews/kits/questions/${q.id}/move`, { dir: -1 }))} aria-label="Move up" title="Move up"><ArrowUp size={13} /></button>
                  <button type="button" className="rounded-md border border-cardline p-1.5 text-charcoal/70 hover:bg-offwhite-200 disabled:opacity-30" disabled={busy || index === questions.length - 1} onClick={() => act(() => api.post(`/hr/interviews/kits/questions/${q.id}/move`, { dir: 1 }))} aria-label="Move down" title="Move down"><ArrowDown size={13} /></button>
                  <button type="button" className="rounded-md border border-cardline p-1.5 text-charcoal/70 hover:bg-offwhite-200" disabled={busy} onClick={() => setForm({ bank, title, question: q })} aria-label="Edit" title="Edit"><Pencil size={13} /></button>
                  <button type="button" className="rounded-md border border-cardline p-1.5 text-[#8C3B2E] hover:bg-[#FBECE9]" disabled={busy} onClick={() => setRemoving(q)} aria-label="Remove" title="Remove"><Trash2 size={13} /></button>
                </div>
              )}
            </li>
          ))}
        </ol>
      </Panel>
    );
  };

  return (
    <div className="space-y-4">
      {error && <Notice tone="error">{error}</Notice>}
      <Panel title="Scoring rules" hint={canEdit ? 'Changed in HR Settings.' : 'Set by the HR Admin in HR Settings.'}
        action={canEdit && <Link to={HR_PAGES.settings}><Button size="sm" variant="outline">HR Settings</Button></Link>}>
        <div className="flex flex-wrap gap-2 text-[13px]">
          {[['Common weight', `${rules.ivCommonWeight}%`], ['Position weight', `${rules.ivRoleWeight}%`], ['Rate at least', `${rules.ivMinRated} questions`], ['Advance at', `${rules.ivAdvance}%`], ['Hold from', `${rules.ivHold}%`]].map(([label, value]) => (
            <span key={label} className="rounded-lg bg-offwhite-100 px-3 py-1.5 text-charcoal/70">{label} <b className="text-charcoal">{value}</b></span>
          ))}
        </div>
      </Panel>
      <div className="grid gap-4 lg:grid-cols-[250px_minmax(0,1fr)]">
        <nav aria-label="Kits" className="flex gap-1.5 overflow-x-auto lg:flex-col">
          {list.map((item) => (
            <button key={item.key} type="button" aria-pressed={selected === item.key} onClick={() => setSelected(item.key)}
              className={`flex shrink-0 items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-[13px] transition ${selected === item.key ? 'border-teal-700 bg-[#EFF4F0] font-bold text-teal-900' : 'border-[#E8DFCB] bg-white text-charcoal/75 hover:border-sage/60'}`}>
              <span>{item.name}</span><span className="text-xs text-charcoal/50">{item.count}</span>
            </button>
          ))}
        </nav>
        <div className="min-w-0 space-y-4">
          {selected === 'common'
            ? <>{block('r1', titles.r1, 'Asked to every candidate, usually in Round 1')}{block('fin', titles.fin, 'Asked to every candidate, usually in the final round')}</>
            : block(selected, titles[selected], 'Only for this position, usually in Round 2')}
        </div>
      </div>

      {form && <QuestionForm bank={form.bank} title={form.title} question={form.question} onClose={() => setForm(null)} onSaved={(next) => { setBanks(next); setForm(null); }} />}
      <Modal open={Boolean(removing)} onClose={() => !busy && setRemoving(null)} title="Remove question">
        {removing && (
          <div className="space-y-4">
            <p className="text-sm text-charcoal">Remove this question from the kit? Ratings already given to it stay on the old scorecards.</p>
            <p className="rounded-lg bg-offwhite-100 px-3 py-2 text-[13px] text-charcoal/75">{removing.text}</p>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setRemoving(null)} disabled={busy}>Back</Button>
              <Button variant="danger" disabled={busy} onClick={async () => { if (await act(() => api.patch(`/hr/interviews/kits/questions/${removing.id}`, { active: false }))) setRemoving(null); }}><Trash2 size={14} />Remove</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
