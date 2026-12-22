import { useEffect, useState } from 'react';
import { Download, ExternalLink } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import { ROLE_FAMILIES, roleFamilyName, todayDay } from '../../constants.js';
import { errorText } from '../../useHr.js';
import { Field, Loading, Notice, inputClass } from '../../components/HrUi.jsx';

// Shared by the hiring intake pages (Manpower & JDs, Job Posts, Candidates): the form options, the forms, the pills.

// ---------- options (GET /hr/intake/meta), loaded once and refreshed after a save ----------
let metaCache = null;
let metaPending = null;
if (typeof window !== 'undefined') {
  window.addEventListener('crm:logout', () => { metaCache = null; });
  window.addEventListener('crm:data-changed', () => { metaCache = null; });
}
export function useIntakeMeta() {
  const [meta, setMeta] = useState(metaCache);
  useEffect(() => {
    let live = true;
    if (!metaPending) metaPending = api.get('/hr/intake/meta', { skipCache: true }).then(({ data }) => { metaCache = data; return data; }).finally(() => { metaPending = null; });
    metaPending.then((data) => { if (live) setMeta(data); }).catch(() => { if (live) setMeta((prev) => prev || null); });
    return () => { live = false; };
  }, []);
  return meta;
}

// A page's data from one GET, with reload.
export function useLoad(url) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    api.get(url, { skipCache: true })
      .then(({ data: body }) => { if (live) { setData(body); setError(''); } })
      .catch((err) => { if (live) setError(errorText(err, 'This could not be loaded. Check the connection and reload.')); });
    return () => { live = false; };
  }, [url, tick]);
  return { data, error, reload: () => setTick((n) => n + 1) };
}

export const copyText = async (text) => {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text; area.setAttribute('readonly', ''); area.style.position = 'fixed'; area.style.opacity = '0';
      document.body.appendChild(area); area.select(); const ok = document.execCommand('copy'); area.remove(); return ok;
    } catch { return false; }
  }
};

// ---------- the PDF kept with a job description ----------
export const JD_PDF_MAX_MB = 20;
export const fileSize = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round((bytes || 0) / 1024))} KB`);
// Why a chosen file cannot be a JD's PDF ('' when it can): checked on the page before anything is sent.
const pdfProblem = (file) => (!file ? '' : !(file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) ? 'Only a PDF can be uploaded here. Choose a PDF file.'
  : file.size > JD_PDF_MAX_MB * 1024 * 1024 ? `The PDF is too big. Choose a PDF under ${JD_PDF_MAX_MB} MB.` : '');
const fileInputClass = `${inputClass} file:mr-3 file:rounded-md file:border-0 file:bg-offwhite-200 file:px-2.5 file:py-1 file:text-xs file:font-bold`;
const fetchJdPdf = async (jd) => {
  const { data } = await api.get(`/hr/intake/jds/${jd.id}/pdf`, { responseType: 'blob', skipCache: true });
  return URL.createObjectURL(new Blob([data], { type: 'application/pdf' }));
};
const saveAs = (url, name) => { const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); };
const pdfNameOf = (jd) => jd.pdfName || `${jd.title}.pdf`;
// Downloads the PDF that was uploaded with this JD (the same file, as it is stored). Throws when it cannot be fetched.
export const downloadJdPdf = async (jd) => {
  const url = await fetchJdPdf(jd);
  saveAs(url, pdfNameOf(jd));
  setTimeout(() => URL.revokeObjectURL(url), 30000);
};
// A JD with something written in it (a JD added as a PDF has none: its PDF is the job description).
export const jdHasText = (jd) => Boolean(jd?.purpose || jd?.responsibilities || jd?.skills);

// Reads a JD's PDF on the page: fetched once and shown in a dialog, with Download and "Open in a new tab".
export function JdPdfViewer({ jd, onClose }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    let made = '';
    fetchJdPdf(jd)
      .then((link) => { made = link; if (live) setUrl(link); else URL.revokeObjectURL(link); })
      .catch(() => { if (live) setError('The PDF could not be opened. Check the connection and try again.'); });
    // Kept a minute after closing, so a tab opened from here still finishes loading.
    return () => { live = false; if (made) setTimeout(() => URL.revokeObjectURL(made), 60000); };
  }, [jd.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal open onClose={onClose} title={jd.title} className="max-w-4xl">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-xs text-charcoal/60">{pdfNameOf(jd)}{jd.pdfSize ? ` · ${fileSize(jd.pdfSize)}` : ''}</span>
          <Button size="sm" variant="outline" disabled={!url} onClick={() => window.open(url, '_blank')}><ExternalLink size={13} />Open in a new tab</Button>
          <Button size="sm" disabled={!url} onClick={() => saveAs(url, pdfNameOf(jd))}><Download size={13} />Download</Button>
        </div>
        {error ? <Notice tone="error">{error}</Notice> : !url ? <Loading>Opening the PDF...</Loading>
          : <iframe title={`${jd.title}: job description PDF`} src={url} className="h-[68dvh] w-full rounded-lg border border-cardline bg-white" />}
        {url && <p className="text-[11.5px] leading-snug text-charcoal/55">If the PDF does not show here (some phones do not show a PDF inside a page), open it in a new tab or download it.</p>}
      </div>
    </Modal>
  );
}
// The JD a job post is written from: the one named like its role, or else the one of its request's role family.
export const jdForPost = (jds, post, requests) => {
  const request = (requests || []).find((r) => r.id === post?.request);
  const role = String(post?.role || '').toLowerCase();
  return (jds || []).find((j) => j.title.toLowerCase() === role) || (jds || []).find((j) => request && j.roleFamily === request.roleFamily) || null;
};

// ---------- pills ----------
const STAGE_TONES = {
  New: 'default', Contacted: 'default', Interested: 'teal', 'Pre-form done': 'teal', 'Round 1 (HR)': 'purple', 'Round 2 (Role)': 'purple',
  'Final round': 'purple', Offer: 'amber', 'Joined (TRP)': 'green', Hold: 'orange', Rejected: 'danger', Dropped: 'inactive',
};
export const StagePill = ({ stage }) => <Badge tone={STAGE_TONES[stage] || 'default'}>{stage}</Badge>;
const REQUEST_TONES = { Planned: 'amber', Approved: 'teal', Open: 'purple', Filled: 'green', Cancelled: 'inactive' };
export const RequestPill = ({ status }) => <Badge tone={REQUEST_TONES[status] || 'default'}>{status === 'Planned' ? 'Waiting for approval' : status}</Badge>;
const POST_TONES = { Live: 'green', Draft: 'default', Paused: 'amber', Closed: 'inactive', Planned: 'default', Done: 'inactive' };
export const PostPill = ({ status }) => <Badge tone={POST_TONES[status] || 'default'}>{status}</Badge>;
// A follow-up date: red when overdue, amber when due today.
export const FollowUpPill = ({ day, today = todayDay(), label = '' }) => {
  if (!day) return null;
  const tone = day < today ? 'danger' : day === today ? 'amber' : 'default';
  const text = new Date(`${day}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return <Badge tone={tone}>{label}{day < today ? `Overdue ${text}` : day === today ? 'Due today' : text}</Badge>;
};

// ---------- a modal form shell ----------
function FormModal({ open, title, onClose, onSubmit, busy, error, submitLabel = 'Save', children, wide = false, extra }) {
  return (
    <Modal open={open} onClose={() => !busy && onClose()} title={title} className={wide ? 'max-w-2xl' : 'max-w-lg'}>
      <form onSubmit={(event) => { event.preventDefault(); onSubmit(); }} className="space-y-4">
        {children}
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex flex-wrap justify-end gap-2 border-t border-cardline pt-4">
          {extra}
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Saving...' : submitLabel}</Button>
        </div>
      </form>
    </Modal>
  );
}

// Sends a form: POST when there is no id, PATCH otherwise. Returns { busy, error, send }.
function useSend(onSaved) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async (request, extra) => {
    setBusy(true); setError('');
    try { const { data } = await request(); onSaved(data, extra); return data; } catch (err) { setError(errorText(err)); return null; } finally { setBusy(false); }
  };
  return { busy, error, setError, send };
}

const grid = 'grid gap-3 sm:grid-cols-2';
const FamilySelect = ({ value, onChange }) => (
  <select className={inputClass} value={value} onChange={onChange}>{ROLE_FAMILIES.map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}</select>
);
const changedOnly = (form, start) => Object.fromEntries(Object.entries(form).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(start[key])));

// ---------- manpower request ----------
export function RequestForm({ request, meta, prefill = {}, onClose, onSaved }) {
  const editing = Boolean(request?.id);
  const start = {
    role: request?.role || prefill.role || '', roleFamily: request?.roleFamily || prefill.roleFamily || 'counsellor', department: request?.department || prefill.department || '',
    positions: String(request?.positions || prefill.positions || 1), reason: request?.reason || prefill.reason || '', priority: request?.priority || prefill.priority || 'Medium',
    status: request?.status || 'Planned', jd: request?.jd || '', salaryMin: request?.salaryMin ? String(request.salaryMin) : '', salaryMax: request?.salaryMax ? String(request.salaryMax) : '',
    raisedOn: request?.raisedOn || todayDay(), neededBy: request?.neededBy || '', notes: request?.notes || '',
  };
  const [form, setForm] = useState(start);
  const { busy, error, send } = useSend(onSaved);
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const setFamily = (event) => {
    const family = ROLE_FAMILIES.find((f) => f.key === event.target.value);
    setForm((prev) => ({ ...prev, roleFamily: event.target.value, department: prev.department || family?.department || '' }));
  };
  const moves = { Approved: ['Approved', 'Open', 'Filled'], Open: ['Open', 'Filled'], Filled: ['Filled', 'Open'] }[request?.status] || [];
  const departments = [...new Set([...(meta?.departments || []), form.department].filter(Boolean))];
  const submit = () => send(() => (editing ? api.patch(`/hr/intake/requests/${request.id}`, changedOnly(form, start)) : api.post('/hr/intake/requests', { ...form, status: undefined })));
  return (
    <FormModal open title={editing ? `Edit request: ${request.role}` : 'New manpower request'} onClose={onClose} onSubmit={submit} busy={busy} error={error} submitLabel={editing ? 'Save changes' : 'Raise request'} wide>
      {!editing && <Notice>A new request waits for the HR Admin's approval. Once approved, post the job and add applicants to it.</Notice>}
      <div className={grid}>
        <Field label="Role" required><input className={inputClass} required maxLength={80} value={form.role} onChange={set('role')} placeholder="e.g. Sales Counsellor" list="intake-roles" autoFocus /></Field>
        <Field label="Role family" hint="Decides the interview kit, TRP and the login the hire gets."><FamilySelect value={form.roleFamily} onChange={setFamily} /></Field>
        <Field label="Department">
          <select className={inputClass} value={form.department} onChange={set('department')}><option value="">Choose a department</option>{departments.map((d) => <option key={d} value={d}>{d}</option>)}</select>
        </Field>
        <Field label="Positions" required><input className={inputClass} type="number" min={1} max={200} required value={form.positions} onChange={set('positions')} /></Field>
        <Field label="Why needed" hint="Growth, replacement or new service." className="sm:col-span-2"><input className={inputClass} maxLength={500} value={form.reason} onChange={set('reason')} /></Field>
        <Field label="Priority"><select className={inputClass} value={form.priority} onChange={set('priority')}>{['High', 'Medium', 'Low'].map((p) => <option key={p}>{p}</option>)}</select></Field>
        {editing && moves.length > 0 ? (
          <Field label="Status" hint="Approving and cancelling have their own buttons."><select className={inputClass} value={form.status} onChange={set('status')}>{moves.map((s) => <option key={s}>{s}</option>)}</select></Field>
        ) : <Field label="Status"><input className={inputClass} disabled value={editing ? (request.status === 'Planned' ? 'Waiting for approval' : request.status) : 'Planned (waiting for approval)'} /></Field>}
        <Field label="Raised on"><input className={inputClass} type="date" value={form.raisedOn} onChange={set('raisedOn')} /></Field>
        <Field label="Needed by"><input className={inputClass} type="date" value={form.neededBy} onChange={set('neededBy')} /></Field>
        <Field label="Salary from ₹ per month"><input className={inputClass} type="number" min={0} value={form.salaryMin} onChange={set('salaryMin')} /></Field>
        <Field label="Salary up to ₹ per month"><input className={inputClass} type="number" min={0} value={form.salaryMax} onChange={set('salaryMax')} /></Field>
        <Field label="Job description" className="sm:col-span-2">
          <select className={inputClass} value={form.jd} onChange={set('jd')}><option value="">None chosen</option>{(meta?.jds || []).map((j) => <option key={j.id} value={j.id}>{j.title}{j.hasPdf ? ' (PDF)' : ''}</option>)}</select>
        </Field>
        <Field label="Notes" className="sm:col-span-2"><textarea className={`${inputClass} min-h-[60px]`} maxLength={1000} value={form.notes} onChange={set('notes')} /></Field>
      </div>
      <datalist id="intake-roles">{(meta?.roles || []).map((r) => <option key={r} value={r} />)}</datalist>
    </FormModal>
  );
}

// ---------- job description ----------
export function JdForm({ jd, onClose, onSaved }) {
  const editing = Boolean(jd?.id);
  const start = { title: jd?.title || '', roleFamily: jd?.roleFamily || 'counsellor', purpose: jd?.purpose || '', responsibilities: jd?.responsibilities || '', skills: jd?.skills || '', kras: jd?.kras || '', notes: jd?.notes || '' };
  const [form, setForm] = useState(start);
  const [file, setFile] = useState(null);
  const { busy, error, setError, send } = useSend(onSaved);
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const pick = (event) => {
    const chosen = event.target.files?.[0] || null;
    const problem = pdfProblem(chosen);
    if (problem) event.target.value = '';
    setError(problem); setFile(problem ? null : chosen);
  };
  const submit = () => send(() => {
    const fields = editing ? changedOnly(form, start) : form;
    let body = fields;
    if (file) {
      body = new FormData();
      Object.entries(fields).forEach(([key, value]) => body.append(key, value));
      body.append('file', file);
    }
    return editing ? api.patch(`/hr/intake/jds/${jd.id}`, body) : api.post('/hr/intake/jds', body);
  });
  return (
    <FormModal open title={editing ? `Edit JD: ${jd.title}` : 'Add a job description'} onClose={onClose} onSubmit={submit} busy={busy} error={error} wide
      extra={editing && <Button variant="ghost" disabled={busy} onClick={() => send(() => api.patch(`/hr/intake/jds/${jd.id}`, { archived: !jd.archived }))}>{jd.archived ? 'Restore' : 'Archive'}</Button>}>
      <div className={grid}>
        <Field label="Job title" required><input className={inputClass} required maxLength={80} value={form.title} onChange={set('title')} autoFocus /></Field>
        <Field label="Role family"><FamilySelect value={form.roleFamily} onChange={set('roleFamily')} /></Field>
      </div>
      <Field label="Purpose"><textarea className={`${inputClass} min-h-[56px]`} maxLength={500} value={form.purpose} onChange={set('purpose')} /></Field>
      <Field label="Responsibilities" hint="One per line."><textarea className={`${inputClass} min-h-[120px]`} maxLength={3000} value={form.responsibilities} onChange={set('responsibilities')} /></Field>
      <Field label="Skills needed"><textarea className={`${inputClass} min-h-[56px]`} maxLength={1000} value={form.skills} onChange={set('skills')} /></Field>
      <Field label="KRAs and KPIs"><textarea className={`${inputClass} min-h-[56px]`} maxLength={1000} value={form.kras} onChange={set('kras')} /></Field>
      <Field label="Salary range and notes"><textarea className={`${inputClass} min-h-[56px]`} maxLength={1000} value={form.notes} onChange={set('notes')} /></Field>
      <Field label="JD as a PDF" hint={`Optional. PDF only, up to ${JD_PDF_MAX_MB} MB. It is stored compressed, and can be downloaded from this JD and from its job posts.`}>
        <input className={fileInputClass} type="file" accept="application/pdf,.pdf" disabled={busy} onChange={pick} />
        {jd?.hasPdf && <span className="mt-1 block text-xs text-charcoal/70">{file ? `This takes the place of ${jd.pdfName}.` : `Uploaded now: ${jd.pdfName} (${fileSize(jd.pdfSize)}). Choose a file only to replace it.`}</span>}
      </Field>
    </FormModal>
  );
}

// The short way to add a JD: only its PDF, with the job title it is chosen by. Nothing else is typed.
export function JdPdfForm({ onClose, onSaved }) {
  const [form, setForm] = useState({ title: '', roleFamily: 'counsellor' });
  const [file, setFile] = useState(null);
  const { busy, error, setError, send } = useSend(onSaved);
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const pick = (event) => {
    const chosen = event.target.files?.[0] || null;
    const problem = pdfProblem(chosen);
    if (problem) event.target.value = '';
    setError(problem); setFile(problem ? null : chosen);
    // The file's own name is offered as the job title, when none is typed yet.
    if (chosen && !problem) setForm((prev) => (prev.title.trim() ? prev : { ...prev, title: chosen.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) }));
  };
  const submit = () => {
    if (!file) { setError('Choose the PDF of the job description.'); return; }
    send(() => {
      const body = new FormData();
      body.append('title', form.title); body.append('roleFamily', form.roleFamily); body.append('file', file);
      return api.post('/hr/intake/jds', body);
    });
  };
  return (
    <FormModal open title="Add a JD as a PDF" onClose={onClose} onSubmit={submit} busy={busy} error={error} submitLabel="Upload and save">
      <Field label="JD PDF" required hint={`PDF only, up to ${JD_PDF_MAX_MB} MB. It is stored compressed.`}>
        <input className={fileInputClass} type="file" accept="application/pdf,.pdf" disabled={busy} onChange={pick} />
      </Field>
      <Field label="Job title" required hint="The name this JD is shown and chosen by."><input className={inputClass} required maxLength={80} value={form.title} onChange={set('title')} placeholder="e.g. Sales Counsellor" /></Field>
      <Field label="Role family"><FamilySelect value={form.roleFamily} onChange={set('roleFamily')} /></Field>
    </FormModal>
  );
}

// ---------- job post ----------
// What one channel of a job post keeps for itself.
const CHANNEL_START = { cost: '', link: '', applicants: '', shortlisted: '', hired: '' };
// A new job post goes on one or several channels at once (one post is saved per channel, so each channel keeps its
// own cost, link, numbers and applicants). An existing post is one channel: it is edited alone.
export function PostForm({ post, meta, posts = [], prefill = {}, onClose, onSaved }) {
  const editing = Boolean(post?.id);
  const start = {
    request: post?.request || prefill.request || '', role: post?.role || prefill.role || '', channel: post?.channel || prefill.channel || 'Naukri', postedOn: post?.postedOn || todayDay(),
    cost: post?.cost ? String(post.cost) : '', applicants: post ? String(post.applicants || 0) : '', shortlisted: post ? String(post.shortlisted || 0) : '', hired: post ? String(post.hired || 0) : '',
    status: post?.status || 'Live', link: post?.link || '',
  };
  const [form, setForm] = useState(start);
  // New post: the chosen channels, each with its own details. { Naukri: { cost, link, ... }, LinkedIn: { ... } }
  const [picked, setPicked] = useState({});
  const [touched, setTouched] = useState(false);
  const [localError, setLocalError] = useState('');
  const { busy, error, send } = useSend(onSaved);
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const requests = (meta?.requests || []).filter((r) => ['Approved', 'Open'].includes(r.status) || r.id === form.request);
  const setRequest = (event) => {
    const r = requests.find((x) => x.id === event.target.value);
    setForm((prev) => ({ ...prev, request: event.target.value, role: prev.role || r?.role || '' }));
  };
  const channels = meta?.channels || [];
  // Channels this job is already running on (its request's posts, or the posts of the same role with no request).
  const role = form.role.trim().toLowerCase();
  const used = editing ? [] : posts.filter((p) => p.status !== 'Closed' && (form.request ? p.request === form.request : !p.request && role && p.role.toLowerCase() === role)).map((p) => p.channel);
  const chosen = channels.filter((c) => picked[c] && !used.includes(c));
  const toggle = (channel) => { setTouched(true); setLocalError(''); setPicked((prev) => { const next = { ...prev }; if (next[channel]) delete next[channel]; else next[channel] = { ...CHANNEL_START }; return next; }); };
  const setOf = (channel, key) => (event) => setPicked((prev) => ({ ...prev, [channel]: { ...prev[channel], [key]: event.target.value } }));
  const submit = () => {
    if (editing) return send(() => api.patch(`/hr/intake/posts/${post.id}`, changedOnly(form, start)));
    if (!chosen.length) { setLocalError('Choose at least one channel.'); return null; }
    return send(() => api.post('/hr/intake/posts', { request: form.request, role: form.role, postedOn: form.postedOn, status: form.status, channels: chosen.map((channel) => ({ channel, ...picked[channel] })) }));
  };
  return (
    <FormModal open title={editing ? `Edit post: ${post.role} on ${post.channel}` : 'Post a job'} onClose={onClose} onSubmit={submit} busy={busy} error={localError || error} submitLabel={editing ? 'Save changes' : chosen.length > 1 ? `Save ${chosen.length} posts` : 'Save post'} wide>
      <div className={grid}>
        <Field label="Manpower request" hint="A live post opens an approved request." className="sm:col-span-2">
          <select className={inputClass} value={form.request} onChange={setRequest}><option value="">Not linked to a request</option>{requests.map((r) => <option key={r.id} value={r.id}>{r.role} × {r.positions} ({r.status})</option>)}</select>
        </Field>
        <Field label="Role" required className={editing ? '' : 'sm:col-span-2'}><input className={inputClass} required maxLength={80} value={form.role} onChange={set('role')} list="intake-roles-post" /></Field>
        {editing && <Field label="Channel" required hint="To post this job on another channel too, use Add channel on its card."><select className={inputClass} value={form.channel} onChange={set('channel')}>{channels.map((c) => <option key={c}>{c}</option>)}</select></Field>}
        <Field label="Posted on"><input className={inputClass} type="date" value={form.postedOn} onChange={set('postedOn')} /></Field>
        <Field label="Status"><select className={inputClass} value={form.status} onChange={set('status')}>{(meta?.postStatuses || ['Draft', 'Live', 'Paused', 'Closed']).map((s) => <option key={s}>{s}</option>)}</select></Field>
        {editing && <>
          <Field label="Cost ₹"><input className={inputClass} type="number" min={0} value={form.cost} onChange={set('cost')} /></Field>
          <Field label="Link" hint="The post on the job site."><input className={inputClass} type="url" maxLength={500} value={form.link} onChange={set('link')} placeholder="https://" /></Field>
          <Field label="Applicants (as the site shows)"><input className={inputClass} type="number" min={0} value={form.applicants} onChange={set('applicants')} /></Field>
          <Field label="Shortlisted"><input className={inputClass} type="number" min={0} value={form.shortlisted} onChange={set('shortlisted')} /></Field>
          <Field label="Hired"><input className={inputClass} type="number" min={0} value={form.hired} onChange={set('hired')} /></Field>
        </>}
      </div>

      {!editing && (
        <fieldset className="space-y-3">
          <legend className="text-[13px] font-bold text-charcoal">Channels <span className="text-[#B42318]" aria-hidden="true">*</span><span className="ml-2 font-normal text-charcoal/55">Choose every channel this job is posted on. {chosen.length > 0 ? `${chosen.length} chosen.` : ''}</span></legend>
          <div className="flex flex-wrap gap-2">
            {channels.map((c) => {
              const taken = used.includes(c);
              const on = Boolean(picked[c]) && !taken;
              return (
                <label key={c} className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-[13px] font-semibold transition focus-within:ring-2 focus-within:ring-sage/40 ${taken ? 'cursor-not-allowed border-cardline bg-offwhite-100 text-charcoal/40' : on ? 'border-sage bg-[#E9EFE9] text-sage' : 'border-cardline bg-white text-charcoal/75 hover:border-sage/50'}`}>
                  <input type="checkbox" className="h-3.5 w-3.5 accent-[#5F7466]" checked={on} disabled={taken} onChange={() => toggle(c)} />
                  {c}{taken && <span className="text-[11px] font-normal">already posted</span>}
                </label>
              );
            })}
          </div>
          {touched && !chosen.length && <p className="text-xs text-[#B42318]">Choose at least one channel.</p>}
          {chosen.length > 0 && (
            <ul className="space-y-2.5">
              {chosen.map((c) => (
                <li key={c} className="rounded-xl border border-[#E8DFCB] bg-white p-3">
                  <p className="mb-2 flex items-center justify-between gap-2 text-[13px] font-bold text-charcoal">{c}<button type="button" onClick={() => toggle(c)} className="rounded text-xs font-semibold text-charcoal/55 hover:text-[#B42318] focus-visible:outline focus-visible:outline-2 focus-visible:outline-sage">Remove</button></p>
                  <div className="grid gap-3 sm:grid-cols-[1fr_2fr]">
                    <Field label="Cost ₹"><input className={inputClass} type="number" min={0} value={picked[c].cost} onChange={setOf(c, 'cost')} /></Field>
                    <Field label="Link" hint={`The post on ${c}.`}><input className={inputClass} type="url" maxLength={500} value={picked[c].link} onChange={setOf(c, 'link')} placeholder="https://" /></Field>
                  </div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-3">
                    <Field label="Applicants (as the site shows)"><input className={inputClass} type="number" min={0} value={picked[c].applicants} onChange={setOf(c, 'applicants')} /></Field>
                    <Field label="Shortlisted"><input className={inputClass} type="number" min={0} value={picked[c].shortlisted} onChange={setOf(c, 'shortlisted')} /></Field>
                    <Field label="Hired"><input className={inputClass} type="number" min={0} value={picked[c].hired} onChange={setOf(c, 'hired')} /></Field>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </fieldset>
      )}
      <datalist id="intake-roles-post">{(meta?.roles || []).map((r) => <option key={r} value={r} />)}</datalist>
    </FormModal>
  );
}

// ---------- Meta hiring ad ----------
export function AdForm({ ad, meta, onClose, onSaved }) {
  const editing = Boolean(ad?.id);
  const start = { role: ad?.role || '', location: ad?.location || 'Noida, Sector 27', dailyBudget: ad ? String(ad.dailyBudget || 0) : '', start: ad?.start || todayDay(), applicants: ad ? String(ad.applicants || 0) : '', spend: ad ? String(ad.spend || 0) : '', status: ad?.status || 'Planned', notes: ad?.notes || '' };
  const [form, setForm] = useState(start);
  const { busy, error, send } = useSend(onSaved);
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const submit = () => send(() => (editing ? api.patch(`/hr/intake/ads/${ad.id}`, changedOnly(form, start)) : api.post('/hr/intake/ads', form)));
  return (
    <FormModal open title={editing ? `Edit hiring ad: ${ad.role}` : 'Add a hiring campaign'} onClose={onClose} onSubmit={submit} busy={busy} error={error} wide>
      <div className={grid}>
        <Field label="Role" required><input className={inputClass} required maxLength={80} value={form.role} onChange={set('role')} list="intake-roles-ad" autoFocus /></Field>
        <Field label="Location"><input className={inputClass} maxLength={120} value={form.location} onChange={set('location')} /></Field>
        <Field label="Daily budget ₹"><input className={inputClass} type="number" min={0} value={form.dailyBudget} onChange={set('dailyBudget')} /></Field>
        <Field label="Start"><input className={inputClass} type="date" value={form.start} onChange={set('start')} /></Field>
        <Field label="Applicants"><input className={inputClass} type="number" min={0} value={form.applicants} onChange={set('applicants')} /></Field>
        <Field label="Spend ₹"><input className={inputClass} type="number" min={0} value={form.spend} onChange={set('spend')} /></Field>
        <Field label="Status"><select className={inputClass} value={form.status} onChange={set('status')}>{(meta?.adStatuses || ['Planned', 'Live', 'Paused', 'Done']).map((s) => <option key={s}>{s}</option>)}</select></Field>
        <Field label="Message and targeting notes" className="sm:col-span-2"><textarea className={`${inputClass} min-h-[70px]`} maxLength={1000} value={form.notes} onChange={set('notes')} /></Field>
      </div>
      <datalist id="intake-roles-ad">{(meta?.roles || []).map((r) => <option key={r} value={r} />)}</datalist>
    </FormModal>
  );
}

// ---------- candidate ----------
export function CandidateForm({ candidate, meta, prefill = {}, onClose, onSaved, onOpen }) {
  const editing = Boolean(candidate?.id);
  const start = {
    name: candidate?.name || '', phone: candidate?.phone || '', email: candidate?.email || '', request: candidate?.request || prefill.request || '', post: candidate?.post || prefill.post || '',
    role: candidate?.role || prefill.role || '', roleFamily: candidate?.roleFamily || prefill.roleFamily || 'counsellor', source: candidate?.source || prefill.source || 'Naukri',
    experienceYears: candidate ? String(candidate.experienceYears || 0) : '', currentSalary: candidate?.currentSalary ? String(candidate.currentSalary) : '',
    expectedSalary: candidate?.expectedSalary ? String(candidate.expectedSalary) : '', noticeDays: candidate ? String(candidate.noticeDays || 0) : '',
    location: candidate?.location || '', recruiterName: candidate?.recruiterName || '', nextFollowUp: candidate ? candidate.nextFollowUp || '' : prefill.nextFollowUp || '', notes: candidate?.notes || '',
  };
  const [form, setForm] = useState(start);
  const [duplicate, setDuplicate] = useState(null);
  const { busy, error, send } = useSend(onSaved);
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const requests = (meta?.requests || []).filter((r) => ['Approved', 'Open'].includes(r.status) || r.id === form.request);
  const posts = (meta?.posts || []).filter((p) => !form.request || p.request === form.request || p.id === form.post);
  const setRequest = (event) => {
    const r = requests.find((x) => x.id === event.target.value);
    setForm((prev) => ({ ...prev, request: event.target.value, role: r ? r.role : prev.role, roleFamily: r ? r.roleFamily : prev.roleFamily, post: '' }));
  };
  const setPost = (event) => {
    const p = posts.find((x) => x.id === event.target.value);
    setForm((prev) => ({ ...prev, post: event.target.value, source: p ? p.channel : prev.source, role: prev.role || p?.role || '', request: prev.request || p?.request || '' }));
  };
  const submit = async (allowDuplicate = false) => {
    setDuplicate(null);
    const body = editing ? changedOnly(form, start) : { ...form };
    if (allowDuplicate) body.allowDuplicate = true;
    // A 409 means another candidate has this phone: offer to open them or to save anyway.
    await send(async () => {
      try { return await (editing ? api.patch(`/hr/intake/candidates/${candidate.id}`, body) : api.post('/hr/intake/candidates', body)); } catch (err) {
        if (err.response?.status === 409 && err.response.data?.duplicate) setDuplicate(err.response.data.duplicate);
        throw err;
      }
    });
  };
  return (
    <FormModal open title={editing ? `Edit ${candidate.name}` : 'Add a candidate'} onClose={onClose} onSubmit={() => submit(false)} busy={busy} error={error} submitLabel={editing ? 'Save changes' : 'Add candidate'} wide
      extra={duplicate && <>
        {onOpen && <Button variant="outline" onClick={() => onOpen(duplicate.id)}>Open {duplicate.name}</Button>}
        <Button variant="orange" disabled={busy} onClick={() => submit(true)}>Save anyway</Button>
      </>}>
      <div className={grid}>
        <Field label="Name" required><input className={inputClass} required maxLength={100} value={form.name} onChange={set('name')} autoFocus /></Field>
        <Field label="Phone" required><input className={inputClass} required inputMode="tel" maxLength={20} value={form.phone} onChange={set('phone')} /></Field>
        <Field label="Email"><input className={inputClass} type="email" maxLength={120} value={form.email} onChange={set('email')} /></Field>
        <Field label="Location"><input className={inputClass} maxLength={120} value={form.location} onChange={set('location')} /></Field>
        <Field label="Manpower request" hint="The opening this person applied for.">
          <select className={inputClass} value={form.request} onChange={setRequest}><option value="">Not linked</option>{requests.map((r) => <option key={r.id} value={r.id}>{r.role} ({r.status})</option>)}</select>
        </Field>
        <Field label="Came from post">
          <select className={inputClass} value={form.post} onChange={setPost}><option value="">Not from a post</option>{posts.map((p) => <option key={p.id} value={p.id}>{p.role} · {p.channel}</option>)}</select>
        </Field>
        <Field label="Applying for"><input className={inputClass} maxLength={80} value={form.role} onChange={set('role')} list="intake-roles-cand" /></Field>
        <Field label="Role family"><FamilySelect value={form.roleFamily} onChange={set('roleFamily')} /></Field>
        <Field label="Source"><select className={inputClass} value={form.source} onChange={set('source')}>{(meta?.channels || []).map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Experience (years)"><input className={inputClass} type="number" min={0} max={60} step="0.5" value={form.experienceYears} onChange={set('experienceYears')} /></Field>
        <Field label="Current salary ₹"><input className={inputClass} type="number" min={0} value={form.currentSalary} onChange={set('currentSalary')} /></Field>
        <Field label="Expected salary ₹"><input className={inputClass} type="number" min={0} value={form.expectedSalary} onChange={set('expectedSalary')} /></Field>
        <Field label="Notice period (days)"><input className={inputClass} type="number" min={0} max={365} value={form.noticeDays} onChange={set('noticeDays')} /></Field>
        <Field label="Next follow-up" hint={editing ? '' : 'Empty = tomorrow.'}><input className={inputClass} type="date" value={form.nextFollowUp} onChange={set('nextFollowUp')} /></Field>
        <Field label="Recruiter" hint={editing ? '' : 'Empty = you.'}><input className={inputClass} maxLength={100} value={form.recruiterName} onChange={set('recruiterName')} /></Field>
        <Field label="Notes" className="sm:col-span-2"><textarea className={`${inputClass} min-h-[60px]`} maxLength={2000} value={form.notes} onChange={set('notes')} /></Field>
      </div>
      <datalist id="intake-roles-cand">{(meta?.roles || []).map((r) => <option key={r} value={r} />)}</datalist>
    </FormModal>
  );
}

// ---------- a call ----------
export function CallForm({ candidate, meta, onClose, onSaved }) {
  const tomorrow = new Date(`${todayDay()}T00:00:00`); tomorrow.setDate(tomorrow.getDate() + 1);
  const [form, setForm] = useState({ date: todayDay(), outcome: '', note: '', nextFollowUp: tomorrow.toLocaleDateString('en-CA') });
  const { busy, error, send } = useSend(onSaved);
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const outcomes = meta?.callOutcomes || ['Connected: interested', 'Connected: needs time', 'Not interested', 'No answer', 'Switched off', 'Call back requested', 'Wrong number'];
  return (
    <FormModal open title={`Log a call: ${candidate.name}`} onClose={onClose} onSubmit={() => send(() => api.post(`/hr/intake/candidates/${candidate.id}/calls`, form))} busy={busy} error={error} submitLabel="Log call">
      {candidate.phone && <p className="text-sm text-charcoal/70">Phone: <a className="font-semibold text-sage" href={`tel:${candidate.phone}`}>{candidate.phone}</a> · now {candidate.stage}</p>}
      <div className={grid}>
        <Field label="Date"><input className={inputClass} type="date" max={todayDay()} value={form.date} onChange={set('date')} /></Field>
        <Field label="Outcome" required><select className={inputClass} required value={form.outcome} onChange={set('outcome')}><option value="">Choose</option>{outcomes.map((o) => <option key={o}>{o}</option>)}</select></Field>
      </div>
      <Field label="What was said"><textarea className={`${inputClass} min-h-[70px]`} maxLength={1000} value={form.note} onChange={set('note')} /></Field>
      {form.outcome !== 'Not interested' ? (
        <Field label="Next follow-up"><input className={inputClass} type="date" min={form.date} value={form.nextFollowUp} onChange={set('nextFollowUp')} /></Field>
      ) : <Notice tone="warn">The candidate will be moved to Dropped and their follow-up cleared.</Notice>}
      <p className="text-xs text-charcoal/55">"Connected: interested" moves a New or Contacted candidate to Interested; any other call moves a New candidate to Contacted.</p>
    </FormModal>
  );
}

// ---------- the pre-interview form ----------
export function PreFormModal({ candidate, meta, onClose, onSaved }) {
  const fields = meta?.preFields || [];
  const [form, setForm] = useState(() => Object.fromEntries((candidate.preForm || []).map((a) => [a.key, a.value])));
  const { busy, error, send } = useSend(onSaved);
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  return (
    <FormModal open title={`Pre-interview form: ${candidate.name}`} onClose={onClose} onSubmit={() => send(() => api.put(`/hr/intake/candidates/${candidate.id}/pre-form`, form))} busy={busy} error={error} wide>
      <Notice>Ask these on the first call. The interviewer reads them before Round 1. Saving moves a New, Contacted or Interested candidate to Pre-form done, and fills experience, salary and notice on the profile.</Notice>
      {!fields.length && <Notice tone="warn">The form could not be loaded. Close and try again.</Notice>}
      <div className={grid}>
        {fields.map((f) => (
          <Field key={f.key} label={f.label} className={f.type === 'area' ? 'sm:col-span-2' : ''}>
            {f.type === 'area' ? <textarea className={`${inputClass} min-h-[56px]`} maxLength={1000} value={form[f.key] || ''} onChange={set(f.key)} />
              : f.type === 'select' ? <select className={inputClass} value={form[f.key] || ''} onChange={set(f.key)}><option value="">Not asked</option>{f.options.map((o) => <option key={o}>{o}</option>)}</select>
                : <input className={inputClass} type={f.type === 'number' ? 'number' : 'text'} min={f.type === 'number' ? 0 : undefined} step={f.key === 'yrs' ? '0.5' : undefined} maxLength={300} value={form[f.key] || ''} onChange={set(f.key)} />}
          </Field>
        ))}
      </div>
    </FormModal>
  );
}

export { roleFamilyName };
