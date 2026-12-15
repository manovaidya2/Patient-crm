import { useEffect, useMemo, useState } from 'react';
import { Archive, ArchiveRestore, Copy, FileText, Paperclip, Pencil, Plus, Printer, Send } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { formatDay } from '../../constants.js';
import { errorText } from '../../useHr.js';
import PersonSelect from '../../components/PersonSelect.jsx';
import { DataTable, Empty, Field, Loading, Notice, PageHeader, Panel, Tabs, inputClass } from '../../components/HrUi.jsx';
import DeleteRecord from '../../components/DeleteRecord.jsx';
import { copyText, downloadFile, printLetter, useLoad, useSaver, useTabParam } from './policyUi.js';

const fill = (text, values) => String(text || '').replace(/\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g, (match, field) => (values[field] ? values[field] : `[${field}]`));
const fieldsOf = (template) => {
  const seen = [];
  `${template?.subject || ''}\n${template?.body || ''}`.replace(/\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g, (m, f) => { if (!seen.includes(f)) seen.push(f); return m; });
  return seen;
};
// Fields the records fill: shown, not typed (date can be changed).
const LOCKED = ['name', 'designation'];

// The generator: template + person (employee or candidate) -> the letter, filled from the records.
function Generator({ templates, params, onIssued }) {
  const live = templates.filter((t) => t.isActive);
  const [templateId, setTemplateId] = useState(() => live.find((t) => t.key === params.get('template') || t.id === params.get('template'))?.id || live[0]?.id || '');
  const [kind, setKind] = useState(params.get('candidate') || params.get('offer') ? 'candidate' : 'employee');
  // A letter for an offer (from Final Round & Offers): its candidate, with the offer's salary and joining date.
  const [offerId, setOfferId] = useState(params.get('offer') || '');
  const [personId, setPersonId] = useState(params.get('person') || '');
  const [candidateId, setCandidateId] = useState(params.get('candidate') || '');
  const [candidates, setCandidates] = useState([]);
  const [auto, setAuto] = useState({});
  const [typed, setTyped] = useState({});
  const [sentBy, setSentBy] = useState('Email');
  const [notice, setNotice] = useState('');
  const [contextError, setContextError] = useState('');
  const { busy, error, setError, run } = useSaver();
  const template = live.find((t) => t.id === templateId);

  useEffect(() => { api.get('/hr/policy/letters/candidates', { skipCache: true }).then(({ data }) => setCandidates(data.candidates || [])).catch(() => setCandidates([])); }, []);
  const who = kind === 'employee' ? personId : offerId || candidateId;
  useEffect(() => {
    setAuto({}); setContextError('');
    if (!who) return;
    const query = kind === 'employee' ? `personId=${who}` : offerId ? `offerId=${offerId}` : `candidateId=${who}`;
    api.get(`/hr/policy/letters/context?${query}`, { skipCache: true }).then(({ data }) => { setAuto(data.auto || {}); if (offerId && data.candidateId) setCandidateId(data.candidateId); }).catch((err) => setContextError(errorText(err, 'Could not read this person\'s details')));
  }, [kind, who, offerId]);

  const fields = fieldsOf(template);
  const values = { ...auto, ...Object.fromEntries(Object.entries(typed).filter(([, v]) => v !== '')), ...(auto.name ? { name: auto.name } : {}) };
  const subject = fill(template?.subject, values);
  const body = fill(template?.body, values);
  const missing = fields.filter((f) => !values[f]);
  const grouped = useMemo(() => live.reduce((map, t) => ({ ...map, [t.category]: [...(map[t.category] || []), t] }), {}), [live]);

  const issue = () => run(() => api.post('/hr/policy/letters', { templateId, ...(kind === 'employee' ? { personId } : offerId ? { offerId } : { candidateId }), values: typed, sentBy }), (data) => {
    setNotice(`"${data.letter.templateName}" issued to ${data.letter.personName} and kept in Issued letters.`); onIssued();
  });

  if (!live.length) return <Empty>No template in use. Add one in the Template library.</Empty>;
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <Panel title="Letter and mail generator" hint="Name, designation, dates, salary and notice terms fill in from the records. Fields in [brackets] still need a value.">
        <div className="space-y-3">
          <Field label="Template">
            <select className={inputClass} value={templateId} onChange={(e) => { setTemplateId(e.target.value); setTyped({}); setNotice(''); }}>
              {Object.entries(grouped).map(([group, list]) => <optgroup key={group} label={group}>{list.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>)}
            </select>
          </Field>
          <div className="flex gap-1.5" role="radiogroup" aria-label="Letter for">
            {[['employee', 'An employee'], ['candidate', 'A candidate']].map(([key, label]) => (
              <button key={key} type="button" role="radio" aria-checked={kind === key} onClick={() => { setKind(key); setNotice(''); }} className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${kind === key ? 'border-teal-700 bg-teal-700 text-white' : 'border-cardline bg-white text-charcoal/75'}`}>{label}</button>
            ))}
          </div>
          <Field label="For">
            {kind === 'employee' ? <PersonSelect value={personId} onChange={(id) => { setPersonId(id); setNotice(''); }} placeholder="Choose the employee" />
              : <select className={inputClass} value={candidateId} onChange={(e) => { setCandidateId(e.target.value); setOfferId(''); setNotice(''); }}><option value="">Choose the candidate</option>{candidates.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.role || 'No role'} · {c.stage}</option>)}</select>}
          </Field>
          {contextError && <Notice tone="error">{contextError}</Notice>}
          {fields.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              {fields.map((f) => {
                const fromRecord = Boolean(auto[f]);
                const locked = fromRecord && LOCKED.includes(f);
                return (
                  <Field key={f} label={f} hint={fromRecord ? (locked ? 'From the records' : 'From the records; type to change') : undefined}>
                    <input className={inputClass} disabled={locked} value={typed[f] ?? ''} placeholder={auto[f] || ''} onChange={(e) => setTyped({ ...typed, [f]: e.target.value })} />
                  </Field>
                );
              })}
            </div>
          )}
          <Field label="Sent by">
            <select className={inputClass} value={sentBy} onChange={(e) => setSentBy(e.target.value)}>{['Email', 'WhatsApp', 'Printed', 'By hand'].map((x) => <option key={x}>{x}</option>)}</select>
          </Field>
        </div>
      </Panel>
      <Panel title="Preview" action={<div className="flex flex-wrap gap-1.5">
        <Button size="sm" variant="outline" onClick={() => copyText(`Subject: ${subject}\n\n${body}`).then((ok) => setNotice(ok ? 'Copied.' : 'Could not copy. Select the text instead.'))}><Copy size={13} />Copy</Button>
        <Button size="sm" variant="outline" onClick={() => printLetter({ subject, body, date: values.date || '' })}><Printer size={13} />Print</Button>
      </div>}>
        <article className="rounded-lg border border-[#EFE6D2] bg-[#FFFDF8] p-4 font-serif text-[14px] leading-relaxed text-charcoal sm:p-6">
          <p className="mb-3 font-sans text-[13px] font-bold">Subject: {subject}</p>
          <p className="whitespace-pre-wrap">{body}</p>
        </article>
        {notice && <div className="mt-3"><Notice tone="good">{notice}</Notice></div>}
        {error && <div className="mt-3"><Notice tone="error">{error}</Notice></div>}
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
          {missing.length > 0 && <span className="mr-auto text-xs text-[#C2410C]">Still to fill: {missing.join(', ')}</span>}
          <Button disabled={busy || !who || missing.length > 0} onClick={() => { setError(''); issue(); }}><Send size={14} />{busy ? 'Saving...' : 'Issue and keep a copy'}</Button>
        </div>
      </Panel>
    </div>
  );
}

function TemplateForm({ form, setForm, categories, onClose, onSaved }) {
  const { busy, error, run } = useSaver();
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const save = (e) => {
    e.preventDefault();
    const body = { name: form.name, category: form.category, subject: form.subject, body: form.body };
    run(() => (form.id ? api.patch(`/hr/policy/templates/${form.id}`, body) : api.post('/hr/policy/templates', body)), onSaved);
  };
  return (
    <form onSubmit={save} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Template" required><input className={inputClass} required minLength={2} maxLength={100} value={form.name} onChange={set('name')} /></Field>
        <Field label="Group"><select className={inputClass} value={form.category} onChange={set('category')}>{categories.map((c) => <option key={c}>{c}</option>)}</select></Field>
      </div>
      <Field label="Subject"><input className={inputClass} maxLength={200} value={form.subject} onChange={set('subject')} /></Field>
      <Field label="Body" required hint="Use fields like {{name}}, {{designation}}, {{date}}, {{joining}}, {{ctc}}, {{manager}}, {{lwd}}. Others are typed when the letter is made.">
        <textarea className={`${inputClass} min-h-[260px] font-mono text-[13px]`} required maxLength={8000} value={form.body} onChange={set('body')} />
      </Field>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex justify-end gap-2 border-t border-cardline pt-4">
        <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save template'}</Button>
      </div>
    </form>
  );
}

function Library({ data, reload, onUse }) {
  const [form, setForm] = useState(null);
  const { busy, error, run } = useSaver();
  const groups = data.categories.map((c) => [c, data.templates.filter((t) => t.category === c)]).filter(([, list]) => list.length);
  return (
    <div className="space-y-4">
      {!data.canEdit && <Notice>Only the HR Admin or the Super Admin can change templates.</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {data.canEdit && <div className="flex justify-end"><Button onClick={() => setForm({ name: '', category: 'Other', subject: '', body: '' })}><Plus size={14} />Add template</Button></div>}
      {groups.map(([group, list]) => (
        <Panel key={group} title={group} hint={`${list.filter((t) => t.isActive).length} in use`}>
          <ul className="divide-y divide-[#F0E8D8]">
            {list.map((t) => (
              <li key={t.id} className={`flex flex-col gap-2 py-3 sm:flex-row sm:items-center ${t.isActive ? '' : 'opacity-60'}`}>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-charcoal">{t.name}{!t.isActive && <Badge tone="inactive">Archived</Badge>}</p>
                  <p className="truncate text-xs text-charcoal/55">{t.subject || 'No subject'} · fields: {t.fields.join(', ') || 'none'}</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {t.isActive && <Button size="sm" variant="outline" onClick={() => onUse(t)}><FileText size={13} />Use</Button>}
                  {data.canEdit && <Button size="sm" variant="outline" onClick={() => setForm({ ...t })}><Pencil size={13} />Edit</Button>}
                  {data.canEdit && <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => api.patch(`/hr/policy/templates/${t.id}`, { isActive: !t.isActive }), reload)}>{t.isActive ? <><Archive size={13} />Archive</> : <><ArchiveRestore size={13} />Use again</>}</Button>}
                  <DeleteRecord kind="letterTemplate" id={t.id} name={t.name} onDeleted={reload} />
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      ))}
      <Modal open={Boolean(form)} onClose={() => setForm(null)} title={form?.id ? `Edit: ${form.name}` : 'Add a template'} className="max-w-2xl">
        {form && <TemplateForm form={form} setForm={setForm} categories={data.categories} onClose={() => setForm(null)} onSaved={() => { setForm(null); reload(); }} />}
      </Modal>
    </div>
  );
}

function Issued() {
  const { data, error, loading, reload } = useLoad('/hr/policy/letters');
  const [open, setOpen] = useState(null);
  const { busy, error: saveError, run } = useSaver();
  if (error) return <Notice tone="error">{error}</Notice>;
  if (loading) return <Loading />;
  const upload = (file) => {
    const form = new FormData();
    form.append('file', file);
    run(() => api.post(`/hr/policy/letters/${open.id}/signed`, form), (body) => { setOpen(body.letter); reload(); });
  };
  return (
    <>
      <DataTable rows={data.letters} empty="No letter issued yet. Letters issued from the generator are kept here." onRowClick={setOpen}
        columns={[
          { key: 'issuedOn', label: 'Date', render: (l) => formatDay(l.issuedOn) },
          { key: 'personName', label: 'For', render: (l) => <b>{l.personName}</b> },
          { key: 'templateName', label: 'Letter', render: (l) => <>{l.templateName} <span className="text-charcoal/45">· {l.category}</span></> },
          { key: 'sentBy', label: 'Sent by' },
          { key: 'byName', label: 'Issued by' },
          { key: 'signed', label: 'Signed copy', render: (l) => (l.hasSigned ? <Badge tone="green">Kept</Badge> : <span className="text-charcoal/40">None</span>) },
          { key: 'del', label: '', render: (l) => <DeleteRecord kind="letter" id={l.id} name={`${l.templateName}: ${l.personName}`} label="" onDeleted={reload} /> },
        ]} />
      <Modal open={Boolean(open)} onClose={() => setOpen(null)} title={open ? `${open.templateName}: ${open.personName}` : ''} className="max-w-2xl">
        {open && (
          <div className="space-y-4">
            <p className="text-xs text-charcoal/55">Issued {formatDay(open.issuedOn)} by {open.byName} · {open.sentBy}</p>
            <article className="max-h-[50vh] overflow-y-auto rounded-lg border border-[#EFE6D2] bg-[#FFFDF8] p-4 font-serif text-[14px] leading-relaxed"><p className="mb-3 font-sans text-[13px] font-bold">Subject: {open.subject}</p><p className="whitespace-pre-wrap">{open.body}</p></article>
            {saveError && <Notice tone="error">{saveError}</Notice>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={() => printLetter({ subject: open.subject, body: open.body, date: formatDay(open.issuedOn) })}><Printer size={14} />Print</Button>
              {open.hasSigned && <Button variant="outline" onClick={() => downloadFile(`/hr/policy/letters/${open.id}/signed`, open.signedFileName)}><Paperclip size={14} />Signed copy</Button>}
              <label className={`inline-flex cursor-pointer items-center gap-2 rounded-[10px] bg-sage px-3.5 py-2 text-[13px] font-bold text-white ${busy ? 'opacity-50' : ''}`}>
                <Paperclip size={14} />{busy ? 'Uploading...' : open.hasSigned ? 'Replace signed copy' : 'Add signed copy'}
                <input type="file" className="sr-only" accept="image/*,.pdf,.doc,.docx" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f); }} />
              </label>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

// Letters & Templates (confidential: HR team and Super Admin): make a letter from a template filled from the records,
// keep every issued letter, and look after the template library.
export default function Letters() {
  const { data, error, loading, reload } = useLoad('/hr/policy/templates');
  const [tab, setTab, params, setParams] = useTabParam('gen');
  const [genKey, setGenKey] = useState(0);
  if (error) return <Notice tone="error">{error}</Notice>;
  if (loading) return <Loading>Loading letters...</Loading>;
  const use = (t) => { const next = new URLSearchParams(params); next.set('tab', 'gen'); next.set('template', t.id); setParams(next, { replace: true }); setGenKey((k) => k + 1); };
  return (
    <div className="space-y-5">
      <PageHeader title="Letters & Templates" icon={FileText}>Offer, appointment, warning and exit letters, filled from the records. Every letter issued is kept on the person's record.</PageHeader>
      <Notice tone="warn"><b>Confidential.</b> Only the HR team and the Super Admin can open letters and templates.</Notice>
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'gen', label: 'Letter and mail generator' }, { key: 'tpl', label: 'Template library', count: data.templates.filter((t) => t.isActive).length }, { key: 'issued', label: 'Issued letters' }]} />
      {tab === 'gen' && <Generator key={genKey} templates={data.templates} params={params} onIssued={() => {}} />}
      {tab === 'tpl' && <Library data={data} reload={reload} onUse={use} />}
      {tab === 'issued' && <Issued />}
    </div>
  );
}
