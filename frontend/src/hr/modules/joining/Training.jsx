import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, CalendarPlus, Pencil, Plus, Sparkles } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { formatDay } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import JourneyBar from '../../components/JourneyBar.jsx';
import usePeople, { personLabel } from '../../usePeople.js';
import { DataTable, Empty, Field, Loading, Notice, PageHeader, Panel, StatTile, Tabs, inputClass } from '../../components/HrUi.jsx';
import DeleteRecord from '../../components/DeleteRecord.jsx';
import { useAction, useLoad, useTab } from './joiningUi.jsx';
import LinesEditor from './LinesEditor.jsx';

const TABS = ['calendar', 'skills', 'needs', 'paths'];
const STATUS_TONE = { Planned: 'amber', Done: 'green', Cancelled: 'inactive' };
const blank = { topic: '', family: 'ALL', frequency: 'One time', trainer: '', date: '', status: 'Planned', attendees: [], avgScore: '', notes: '' };

function SessionForm({ form, setForm, data, onSubmit, onClose, busy, error }) {
  const { people } = usePeople();
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const toggle = (id) => setForm({ ...form, attendees: form.attendees.includes(id) ? form.attendees.filter((x) => x !== id) : [...form.attendees, id] });
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <Field label="Topic" required><input className={inputClass} required maxLength={150} value={form.topic} onChange={set('topic')} autoFocus /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="For"><select className={inputClass} value={form.family} onChange={set('family')}><option value="ALL">All roles</option>{data.families.map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}</select></Field>
        <Field label="How often"><select className={inputClass} value={form.frequency} onChange={set('frequency')}>{data.frequencies.map((v) => <option key={v}>{v}</option>)}</select></Field>
        <Field label="Trainer"><input className={inputClass} maxLength={100} value={form.trainer} onChange={set('trainer')} /></Field>
        <Field label="Date"><input className={inputClass} type="date" value={form.date} onChange={set('date')} /></Field>
        <Field label="Status"><select className={inputClass} value={form.status} onChange={set('status')}>{data.statuses.map((v) => <option key={v}>{v}</option>)}</select></Field>
        <Field label="Average score (0 to 100)" hint="From the quiz after the session."><input className={inputClass} type="number" min={0} max={100} value={form.avgScore ?? ''} onChange={set('avgScore')} /></Field>
      </div>
      <Field label={`Attendees (${form.attendees.length})`}>
        <div className="max-h-48 space-y-0.5 overflow-y-auto rounded-lg border border-cardline bg-white p-2">
          {people.map((p) => (
            <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-[13px] hover:bg-offwhite-100">
              <input type="checkbox" checked={form.attendees.includes(p.id)} onChange={() => toggle(p.id)} />{personLabel(p)}
            </label>
          ))}
        </div>
      </Field>
      <Field label="Notes"><textarea className={`${inputClass} min-h-[60px]`} maxLength={1000} value={form.notes} onChange={set('notes')} /></Field>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex justify-end gap-2 border-t border-cardline pt-4">
        <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" disabled={busy}>{busy ? 'Saving...' : form.id ? 'Save' : 'Add training'}</Button>
      </div>
    </form>
  );
}

function CalendarTab({ data, reload, setNotice }) {
  const [form, setForm] = useState(null);
  const { busy, error, setError, run } = useAction();
  const open = (session) => {
    setError('');
    setForm(session ? { id: session.id, topic: session.topic, family: session.family, frequency: session.frequency, trainer: session.trainer, date: session.date, status: session.status, attendees: session.attendees.map((a) => a.id), avgScore: session.avgScore ?? '', notes: session.notes } : { ...blank });
  };
  const submit = async (event) => {
    event.preventDefault();
    const { id, ...body } = form;
    const done = await run(() => (id ? api.patch(`/hr/joining/training/${id}`, body) : api.post('/hr/joining/training', body)));
    if (done) { setForm(null); setNotice(id ? 'Training saved.' : 'Training added.'); reload(); }
  };
  const addStandard = async () => { const done = await run(() => api.post('/hr/joining/training/standard')); if (done) { setNotice(done.message); reload(); } };
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Planned" value={data.tiles.planned} hint="Sessions on the calendar" />
        <StatTile label="Done this year" value={data.tiles.doneThisYear} />
        <StatTile label="Average score" value={data.tiles.avgScore === null ? 'No data' : `${data.tiles.avgScore}%`} hint="Of sessions with a quiz score" />
        <StatTile label="Skill gaps" value={data.tiles.skillGaps} alert={data.tiles.skillGaps > 0} hint="Ratings of 1 or 2" />
      </div>
      {error && !form && <Notice tone="error">{error}</Notice>}
      <Panel title="Training calendar" action={<div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={busy} onClick={addStandard}><Sparkles size={13} />Add standard refreshers</Button><Button size="sm" onClick={() => open(null)}><Plus size={13} />Add training</Button></div>}>
        <DataTable rows={data.sessions} onRowClick={open} empty="No training yet. Add one, or add the standard refreshers." columns={[
          { key: 'topic', label: 'Topic', render: (s) => <span className="font-semibold">{s.topic}</span> },
          { key: 'family', label: 'For', render: (s) => s.familyName },
          { key: 'frequency', label: 'How often' },
          { key: 'trainer', label: 'Trainer' },
          { key: 'date', label: 'Date', render: (s) => (s.date ? formatDay(s.date) : <span className="text-charcoal/40">Not set</span>) },
          { key: 'status', label: 'Status', render: (s) => <Badge tone={STATUS_TONE[s.status]}>{s.status}</Badge> },
          { key: 'attended', label: 'Attended', align: 'right', render: (s) => s.attendedCount },
          { key: 'score', label: 'Avg score', align: 'right', render: (s) => (s.avgScore === null || s.avgScore === undefined ? '' : `${s.avgScore}%`) },
          { key: 'del', label: '', render: (s) => <DeleteRecord kind="training" id={s.id} name={s.topic} label="" onDeleted={(message) => { setNotice(message); reload(); }} /> },
        ]} />
      </Panel>
      <Modal open={Boolean(form)} onClose={() => !busy && setForm(null)} title={form?.id ? 'Edit training' : 'Add training'} className="max-w-2xl">
        {form && <SessionForm form={form} setForm={setForm} data={data} onSubmit={submit} onClose={() => setForm(null)} busy={busy} error={error} />}
      </Modal>
    </div>
  );
}

function SkillsTab({ setNotice }) {
  const { data, error, reload } = useLoad('/hr/joining/skills');
  const [editing, setEditing] = useState(false);
  const [local, setLocal] = useState({});
  const action = useAction();
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading />;
  const valueOf = (row, skill) => (local[`${row.id}|${skill}`] !== undefined ? local[`${row.id}|${skill}`] : row.ratings[skill] || '');
  const rate = async (row, skill, value) => {
    setLocal((prev) => ({ ...prev, [`${row.id}|${skill}`]: value }));
    const done = await action.run(() => api.put(`/hr/joining/skills/${row.id}`, { skill, rating: value === '' ? null : Number(value) }));
    if (!done) setLocal((prev) => { const next = { ...prev }; delete next[`${row.id}|${skill}`]; return next; });
  };
  const tone = (v) => (!v ? '' : v <= 2 ? 'bg-[#FDE2E1] text-[#9F1D1D]' : v >= 4 ? 'bg-[#E6F2EA] text-[#1F6B41]' : '');
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <p className="flex-1 text-[13px] text-charcoal/65">Rate 1 (new) to 5 (expert). Ratings of 1 or 2 become training needs.</p>
        <Button variant="outline" onClick={() => { action.setError(''); setEditing(true); }}><Pencil size={14} />Edit skills</Button>
      </div>
      {action.error && !editing && <Notice tone="error">{action.error}</Notice>}
      {!data.rows.length ? <Empty>No one is working yet.</Empty> : (
        <div className="overflow-x-auto rounded-xl border border-[#E8DFCB] bg-white">
          <table className="w-full min-w-[44rem] text-left text-[13px]">
            <thead className="bg-offwhite-100/80 text-[11px] font-bold uppercase tracking-wide text-charcoal/55">
              <tr><th scope="col" className="sticky left-0 bg-offwhite-100 px-3 py-2.5">Person</th>{data.skills.map((s) => <th key={s} scope="col" className="px-2 py-2.5 text-center">{s}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-[#F0E8D8]">
              {data.rows.map((row) => (
                <tr key={row.id}>
                  <th scope="row" className="sticky left-0 bg-white px-3 py-2 text-left font-semibold"><Link to={`${HR_PAGES.employees}/${row.id}`} className="hover:text-teal-800">{row.name}</Link><span className="block text-[11px] font-normal text-charcoal/50">{row.designation || row.department}</span></th>
                  {data.skills.map((skill) => {
                    const v = valueOf(row, skill);
                    return (
                      <td key={skill} className="px-2 py-2 text-center">
                        <select aria-label={`${row.name}: ${skill}`} value={v} onChange={(e) => rate(row, skill, e.target.value)} className={`rounded-md border border-cardline px-1.5 py-1 text-[13px] font-semibold ${tone(Number(v))}`}>
                          <option value="">-</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                        </select>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <LinesEditor open={editing} title="Skills in the matrix" rows={data.skills} columns={null} busy={action.busy} error={action.error} onClose={() => setEditing(false)}
        onSave={async (rows) => { if (await action.run(() => api.put('/hr/joining/library/skills', { list: rows }))) { setEditing(false); setLocal({}); setNotice('Skills saved.'); reload(); } }} />
    </div>
  );
}

function NeedsTab({ setNotice }) {
  const { data, error, reload } = useLoad('/hr/joining/skills');
  const { busy, error: saveError, run } = useAction();
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading />;
  const plan = async (gap) => { const done = await run(() => api.post(`/hr/joining/skills/${gap.person.id}/plan`, { skill: gap.skill })); if (done) { setNotice(done.message); reload(); } };
  return (
    <div className="space-y-4">
      {saveError && <Notice tone="error">{saveError}</Notice>}
      <DataTable rows={data.gaps} rowKey={(g) => `${g.person.id}|${g.skill}`} empty="No skill gaps. Rate skills in the Skills matrix tab." columns={[
        { key: 'person', label: 'Person', render: (g) => <Link to={`${HR_PAGES.employees}/${g.person.id}`} className="font-semibold hover:text-teal-800">{g.person.name}</Link> },
        { key: 'skill', label: 'Skill' },
        { key: 'rating', label: 'Rating', render: (g) => <Badge tone="danger">{g.rating} / 5</Badge> },
        { key: 'act', label: '', render: (g) => (g.planned ? <Badge tone="amber">Training planned</Badge> : <Button size="sm" variant="outline" disabled={busy} onClick={() => plan(g)}><CalendarPlus size={13} />Plan training</Button>) },
      ]} />
    </div>
  );
}

function PathsTab({ data }) {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {data.learningPaths.map((path) => (
        <Panel key={path.key} title={path.name}>
          <ol className="space-y-2">
            {path.steps.map(([when, what]) => <li key={when} className="text-[13px]"><span className="block text-[11px] font-bold uppercase tracking-wide text-sage">{when}</span><span className="text-charcoal">{what}</span></li>)}
          </ol>
        </Panel>
      ))}
    </div>
  );
}

// Training: the calendar of sessions, the skills matrix, the training needs it shows, and the learning paths.
export default function Training() {
  const [tab, setTab] = useTab(TABS, 'calendar');
  const { data, error, reload } = useLoad('/hr/joining/training');
  const [notice, setNotice] = useState('');
  return (
    <div className="space-y-5">
      <JourneyBar kind="people" current="training" />
      <PageHeader title="Training" icon={BookOpen}>Plan the sessions, rate everyone's skills and turn every gap into training.</PageHeader>
      {notice && <Notice tone="good">{notice}</Notice>}
      <Tabs value={tab} onChange={(key) => { setNotice(''); setTab(key); }} tabs={[
        { key: 'calendar', label: 'Training calendar', count: data?.tiles.planned },
        { key: 'skills', label: 'Skills matrix' },
        { key: 'needs', label: 'Training needs', count: data?.tiles.skillGaps, alert: data?.tiles.skillGaps > 0 },
        { key: 'paths', label: 'Learning paths' },
      ]} />
      {(tab === 'calendar' || tab === 'paths') && (error ? <Notice tone="error">{error}</Notice> : !data ? <Loading /> : tab === 'calendar' ? <CalendarTab data={data} reload={reload} setNotice={setNotice} /> : <PathsTab data={data} />)}
      {tab === 'skills' && <SkillsTab setNotice={(m) => { setNotice(m); reload(); }} />}
      {tab === 'needs' && <NeedsTab setNotice={(m) => { setNotice(m); reload(); }} />}
    </div>
  );
}
