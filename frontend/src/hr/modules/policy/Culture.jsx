import { useEffect, useState } from 'react';
import { Cake, CalendarPlus, Heart, Pencil, Plus, Sparkles, Trophy } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { formatDay, todayDay } from '../../constants.js';
import PersonSelect from '../../components/PersonSelect.jsx';
import usePeople from '../../usePeople.js';
import { DataTable, Empty, Field, Loading, Notice, PageHeader, Panel, Tabs, TodayTile, inputClass } from '../../components/HrUi.jsx';
import DeleteRecord from '../../components/DeleteRecord.jsx';
import { useLoad, useSaver, useTabParam } from './policyUi.js';

const addDaysTo = (day, n) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + Number(n || 0)); return d.toISOString().slice(0, 10); };

function ListsTab({ data, reload }) {
  const [form, setForm] = useState(null);
  const { busy, error, run } = useSaver();
  const lists = [['values', 'Our values'], ['rituals', 'Rituals'], ['rules', 'Office rules']];
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><Button variant="outline" onClick={() => setForm(Object.fromEntries(lists.map(([k]) => [k, (data.culture[k] || []).join('\n')])))}><Pencil size={14} />Edit lists</Button></div>
      <div className="grid gap-4 lg:grid-cols-3">
        {lists.map(([key, title]) => (
          <Panel key={key} title={title}>
            <ul className="list-disc space-y-1.5 pl-5 text-[13px] text-charcoal">{(data.culture[key] || []).map((x) => <li key={x}>{x}</li>)}</ul>
          </Panel>
        ))}
      </div>
      <Panel title="How culture is built here">
        <p className="text-sm leading-relaxed text-charcoal/80">Culture is what leaders repeat and reward. Say the values in the Monday meeting, praise the behaviour publicly with a kudos, correct the opposite quickly and privately, and measure it with the weekly pulse.</p>
      </Panel>
      <Modal open={Boolean(form)} onClose={() => setForm(null)} title="Edit values, rituals and office rules" className="max-w-2xl">
        {form && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => api.put('/hr/policy/culture/lists', Object.fromEntries(lists.map(([k]) => [k, form[k].split('\n')]))), () => { setForm(null); reload(); }); }}>
            {lists.map(([key, title]) => <Field key={key} label={title} hint="One per line"><textarea className={`${inputClass} min-h-[120px]`} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></Field>)}
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4"><Button variant="outline" onClick={() => setForm(null)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>Save</Button></div>
          </form>
        )}
      </Modal>
    </div>
  );
}

function KudosForm({ data, initialTo, onClose, onSaved }) {
  const [form, setForm] = useState({ date: todayDay(), toId: initialTo || '', fromId: '', what: '', value: data.lists.values[0] || '' });
  const { busy, error, run } = useSaver();
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => api.post('/hr/policy/culture/kudos', form), onSaved); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="To" required><PersonSelect value={form.toId} onChange={(id) => setForm({ ...form, toId: id })} required placeholder="Who is recognised" /></Field>
        <Field label="From" hint="Empty = you"><PersonSelect value={form.fromId} onChange={(id) => setForm({ ...form, fromId: id })} placeholder="You (HR)" /></Field>
        <Field label="Date"><input className={inputClass} type="date" max={todayDay()} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
        <Field label="Value shown"><select className={inputClass} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })}>{data.lists.values.map((x) => <option key={x}>{x}</option>)}</select></Field>
      </div>
      <Field label="What they did" required><textarea className={`${inputClass} min-h-[80px]`} required minLength={5} maxLength={500} value={form.what} onChange={(e) => setForm({ ...form, what: e.target.value })} /></Field>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex justify-end gap-2 border-t border-cardline pt-4"><Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}><Heart size={14} />{busy ? 'Saving...' : 'Give kudos'}</Button></div>
    </form>
  );
}

function KudosTab({ data, onGive, reload }) {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Top recognised this quarter" hint={`Since ${formatDay(data.quarterFrom)}`}>
          {data.topRecognised.length ? (
            <ol className="space-y-2">{data.topRecognised.map((t, i) => <li key={t.name} className="flex items-center gap-3 text-sm"><span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${i === 0 ? 'bg-[#D9B66F] text-teal-950' : 'bg-[#E9EFE9] text-teal-800'}`}>{i === 0 ? <Trophy size={14} /> : i + 1}</span><span className="flex-1 font-semibold">{t.name}</span><b className="tabular-nums">{t.count}</b></li>)}</ol>
          ) : <Empty>No kudos this quarter yet.</Empty>}
        </Panel>
        <Panel title="Why recognise">
          <p className="text-sm leading-relaxed text-charcoal/80">Public recognition tied to a value shows everyone what good looks like. Aim for at least one kudos per team each week.</p>
          <div className="mt-3"><Button onClick={() => onGive('')}><Heart size={14} />Give kudos</Button></div>
        </Panel>
      </div>
      <Panel title="Recognition wall">
        <DataTable rows={data.kudos} empty="No kudos yet."
          columns={[
            { key: 'date', label: 'Date', render: (k) => formatDay(k.date) },
            { key: 'toName', label: 'To', render: (k) => <b>{k.toName}</b> },
            { key: 'fromName', label: 'From' },
            { key: 'what', label: 'What they did' },
            { key: 'value', label: 'Value', render: (k) => (k.value ? <Badge tone="teal">{k.value}</Badge> : '') },
            { key: 'del', label: '', render: (k) => <DeleteRecord kind="kudos" id={k.id} name={`Kudos to ${k.toName}`} label="" onDeleted={reload} /> },
          ]} />
      </Panel>
    </div>
  );
}

function PulseTab({ data, reload }) {
  const { departments } = usePeople();
  const [form, setForm] = useState(null);
  const { busy, error, run } = useSaver();
  const s = data.pulseScores;
  const show = (v) => (v === null || v === undefined ? '—' : v);
  const rating = (key, max, min = 1) => (
    <select className={inputClass} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })}><option value="">No answer</option>{Array.from({ length: max - min + 1 }, (_, i) => max - i).map((n) => <option key={n} value={n}>{n}</option>)}</select>
  );
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <TodayTile label="Week rating" value={show(s.week)} sub="Out of 5 · last 8 weeks" />
        <TodayTile label="Priority clarity" value={show(s.clarity)} sub="Out of 5" />
        <TodayTile label="Manager support" value={show(s.support)} sub="Out of 5" />
        <TodayTile label="eNPS" value={show(s.enps)} sub={`${s.responses} responses${s.band ? ` · ${s.band}` : ''}`} tone={s.band === 'Strong' ? 'good' : s.band === 'Okay' ? 'warn' : s.band ? 'bad' : ''} />
      </div>
      <Notice>Ask the same 4 questions every Friday (2 minutes, anonymous): how was your week, how clear are your priorities, how supported do you feel, how likely are you to recommend working here. Add the responses below. eNPS = % scoring 9-10 minus % scoring 0-6.</Notice>
      <div className="flex justify-end"><Button onClick={() => setForm({ date: todayDay(), department: '', week: '', clarity: '', support: '', recommend: '', comment: '' })}><Plus size={14} />Add response</Button></div>
      <DataTable rows={data.pulse} empty="No responses yet."
        columns={[
          { key: 'date', label: 'Date', render: (p) => formatDay(p.date) },
          { key: 'department', label: 'Department' },
          { key: 'week', label: 'Week', align: 'right' },
          { key: 'clarity', label: 'Clarity', align: 'right' },
          { key: 'support', label: 'Support', align: 'right' },
          { key: 'recommend', label: 'Recommend', align: 'right' },
          { key: 'comment', label: 'Comment', render: (p) => <span className="text-xs text-charcoal/75">{p.comment}</span> },
          { key: 'del', label: '', render: (p) => <DeleteRecord kind="pulse" id={p.id} name={'Pulse answer'} label="" onDeleted={reload} /> },
        ]} />
      <Modal open={Boolean(form)} onClose={() => setForm(null)} title="Add a pulse response">
        {form && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => api.post('/hr/policy/culture/pulse', form), () => { setForm(null); reload(); }); }}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Date"><input className={inputClass} type="date" max={todayDay()} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
              <Field label="Department"><select className={inputClass} value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })}><option value="">Not given</option>{departments.map((d) => <option key={d}>{d}</option>)}</select></Field>
              <Field label="How was your week? (1-5)">{rating('week', 5)}</Field>
              <Field label="Clarity of priorities (1-5)">{rating('clarity', 5)}</Field>
              <Field label="Support from manager (1-5)">{rating('support', 5)}</Field>
              <Field label="Recommend as a place to work (0-10)">{rating('recommend', 10, 0)}</Field>
            </div>
            <Field label="Comment"><textarea className={`${inputClass} min-h-[60px]`} maxLength={1000} value={form.comment} onChange={(e) => setForm({ ...form, comment: e.target.value })} /></Field>
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4"><Button variant="outline" onClick={() => setForm(null)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>Save response</Button></div>
          </form>
        )}
      </Modal>
    </div>
  );
}

function EventsTab({ data, reload }) {
  const [form, setForm] = useState(null);
  const { busy, error, run } = useSaver();
  const upcoming = data.events.filter((e) => e.date >= data.today);
  const past = data.events.filter((e) => e.date < data.today).reverse();
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Next 30 days" hint="Birthdays and work anniversaries, from the HR records.">
        {data.celebrations.length ? (
          <ul className="space-y-2">{data.celebrations.map((c) => (
            <li key={`${c.id}-${c.kind}`} className="flex items-center gap-3 text-sm">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F3E7CF] text-[#6B4E16]">{c.kind === 'Birthday' ? <Cake size={15} /> : <Sparkles size={15} />}</span>
              <span className="min-w-0 flex-1"><b>{c.name}</b>: {c.kind}{c.years ? ` (${c.years} year${c.years === 1 ? '' : 's'})` : ''}</span>
              <Badge tone={c.today ? 'amber' : 'default'}>{c.today ? 'Today' : formatDay(c.date, { weekday: 'short', day: 'numeric', month: 'short' })}</Badge>
            </li>
          ))}</ul>
        ) : <Empty>Nothing in the next 30 days. Add birth dates and joining dates on the employee profiles.</Empty>}
      </Panel>
      <Panel title="Team events" action={<Button size="sm" onClick={() => setForm({ date: addDaysTo(data.today, 14), title: '', type: data.lists.eventTypes[0], note: '' })}><CalendarPlus size={13} />Add event</Button>}>
        {!data.events.length && <Empty>No events yet.</Empty>}
        <ul className="divide-y divide-[#F0E8D8]">
          {[...upcoming, ...past].map((e) => (
            <li key={e.id} className={`flex items-start gap-3 py-2.5 text-sm ${e.date < data.today ? 'opacity-60' : ''}`}>
              <span className="w-24 shrink-0 text-xs tabular-nums text-charcoal/65">{formatDay(e.date)}</span>
              <span className="min-w-0 flex-1"><b>{e.title}</b> <Badge tone="default">{e.type}</Badge>{e.note && <span className="block text-xs text-charcoal/60">{e.note}</span>}</span>
              <button type="button" className="rounded-md p-1 text-charcoal/45 hover:bg-offwhite-100 hover:text-charcoal" aria-label={`Edit ${e.title}`} onClick={() => setForm({ ...e })}><Pencil size={13} /></button>
              <DeleteRecord kind="event" id={e.id} name={e.title} label="" onDeleted={reload} />
            </li>
          ))}
        </ul>
      </Panel>
      <Modal open={Boolean(form)} onClose={() => setForm(null)} title={form?.id ? 'Edit event' : 'Add a team event'}>
        {form && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); const body = { date: form.date, title: form.title, type: form.type, note: form.note }; run(() => (form.id ? api.patch(`/hr/policy/culture/events/${form.id}`, body) : api.post('/hr/policy/culture/events', body)), () => { setForm(null); reload(); }); }}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Date" required><input className={inputClass} type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
              <Field label="Type"><select className={inputClass} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>{data.lists.eventTypes.map((x) => <option key={x}>{x}</option>)}</select></Field>
            </div>
            <Field label="Event" required><input className={inputClass} required minLength={2} maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
            <Field label="Note"><input className={inputClass} maxLength={500} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4"><Button variant="outline" onClick={() => setForm(null)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>Save</Button></div>
          </form>
        )}
      </Modal>
    </div>
  );
}

// Culture & Engagement: values and rituals, recognition, the weekly pulse, celebrations and events.
export default function Culture() {
  const { data, error, loading, reload } = useLoad('/hr/policy/culture');
  const [tab, setTab, params] = useTabParam(new URLSearchParams(window.location.search).get('person') ? 'kudos' : 'culture');
  const [giving, setGiving] = useState(null); // person id ('' = choose)
  // ?person=<id> (from Employee 360°): open "Give kudos" for that person.
  useEffect(() => { if (params.get('person')) setGiving(params.get('person')); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <Notice tone="error">{error}</Notice>;
  if (loading) return <Loading>Loading...</Loading>;
  return (
    <div className="space-y-5">
      <PageHeader title="Culture & Engagement" icon={Sparkles} actions={<Button onClick={() => setGiving('')}><Plus size={14} />Give kudos</Button>}>Values, rituals, recognition and how the team feels, week by week.</PageHeader>
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'culture', label: 'Values and rituals' }, { key: 'kudos', label: 'Recognition', count: data.kudos.length }, { key: 'pulse', label: 'Pulse and eNPS' }, { key: 'cel', label: 'Celebrations and events', count: data.celebrations.filter((c) => c.today).length, alert: data.celebrations.some((c) => c.today) }]} />
      {tab === 'culture' && <ListsTab data={data} reload={reload} />}
      {tab === 'kudos' && <KudosTab data={data} reload={reload} onGive={setGiving} />}
      {tab === 'pulse' && <PulseTab data={data} reload={reload} />}
      {tab === 'cel' && <EventsTab data={data} reload={reload} />}
      <Modal open={giving !== null} onClose={() => setGiving(null)} title="Give kudos">
        {giving !== null && <KudosForm data={data} initialTo={giving} onClose={() => setGiving(null)} onSaved={() => { setGiving(null); setTab('kudos'); reload(); }} />}
      </Modal>
    </div>
  );
}
