import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Briefcase, CheckCircle2, ClipboardList, Copy, Download, Eye, FileText, Lightbulb, Pencil, Plus, Send, Undo2, Upload, UserPlus, Users, XCircle } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import { formatDay, formatMoney, formatStamp } from '../../constants.js';
import { refreshHrNavCounts, useHrLive } from '../../useHrLive.js';
import { HR_PAGES } from '../../nav.js';
import { errorText } from '../../useHr.js';
import JourneyBar from '../../components/JourneyBar.jsx';
import { DataTable, Empty, Loading, Notice, PageHeader, Panel, StatTile, Tabs } from '../../components/HrUi.jsx';
import { JdForm, JdPdfForm, JdPdfViewer, RequestForm, RequestPill, copyText, downloadJdPdf, fileSize, jdHasText, useIntakeMeta, useLoad } from './intakeUi.jsx';
import DeleteRecord from '../../components/DeleteRecord.jsx';

const ORDER = { Planned: 0, Approved: 1, Open: 2, Filled: 3, Cancelled: 4 };
const salaryText = (r) => (r.salaryMin || r.salaryMax ? `${r.salaryMin ? formatMoney(r.salaryMin) : ''}${r.salaryMin && r.salaryMax ? ' to ' : ''}${r.salaryMax ? formatMoney(r.salaryMax) : ''} a month` : '');

function Mini({ label, value }) {
  return <span className="text-xs text-charcoal/60">{label} <b className="font-bold text-charcoal">{value}</b></span>;
}

// One manpower request: where it stands from approval to joining, and what to do next.
function RequestCard({ request: r, can, busy, onApprove, onCancel, onEdit, onResend, onDeleted, highlight }) {
  const p = r.pipeline || {};
  // The HR Admin sent it back with a note: it waits for HR (edit, then send again), not for the HR Admin.
  const back = r.status === 'Planned' && r.review?.state === 'changes';
  const open = ['Approved', 'Open'].includes(r.status);
  return (
    <article id={`request-${r.id}`} className={`flex flex-col gap-3 rounded-[14px] border bg-white p-4 shadow-card ${highlight ? 'border-[#D9B66F] ring-2 ring-[#D9B66F]/40' : 'border-[#E8DFCB]'}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-[15px] font-bold text-charcoal">{r.role} × {r.positions}</h3>
          <p className="text-xs text-charcoal/60">{[r.department, r.roleFamilyName, r.reason].filter(Boolean).join(' · ')}</p>
        </div>
        {back ? <Badge tone="orange">Changes asked</Badge> : <RequestPill status={r.status} />}
      </div>
      {back && (
        <div className="rounded-lg bg-[#FDF4E3] px-3 py-2.5 text-[#6B4E16]">
          <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.1em] opacity-80"><Undo2 size={12} aria-hidden="true" />Sent back by {r.review.byName || 'the HR Admin'}{r.review.at ? ` · ${formatStamp(r.review.at)}` : ''}</p>
          <p className="mt-0.5 whitespace-pre-line text-[13.5px] leading-relaxed">{r.review.note}</p>
        </div>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <Mini label="Posts" value={p.posts || 0} />
        <Mini label="Applicants" value={p.applicants || 0} />
        <Mini label="Interviewing" value={p.interviewing || 0} />
        <Mini label="Offers" value={p.offers || 0} />
        <Mini label="Joined" value={`${Math.max(p.joined || 0, r.filled || 0)}/${r.positions}`} />
        {r.neededBy && <Mini label="Needed by" value={formatDay(r.neededBy)} />}
        {r.priority === 'High' && <Badge tone="orange">High priority</Badge>}
      </div>
      {(salaryText(r) || r.jdTitle || r.approvedByName) && (
        <p className="text-xs text-charcoal/55">{[salaryText(r), r.jdTitle && `JD: ${r.jdTitle}`, r.approvedByName && `approved by ${r.approvedByName}`].filter(Boolean).join(' · ')}</p>
      )}
      {open && !p.livePosts && <p className="text-xs font-semibold text-[#C2410C]">Not posted yet</p>}
      <div className="mt-auto flex flex-wrap gap-2">
        {back && !can.approve && <>
          <Button size="sm" variant="outline" onClick={() => onEdit(r)}><Pencil size={13} />Edit and fix</Button>
          <Button size="sm" disabled={busy} onClick={() => onResend(r)}><Send size={13} />Changes done, send again</Button>
        </>}
        {back && can.approve && <span className="text-xs text-charcoal/55">With HR for changes. It comes back to Approvals when HR sends it again.</span>}
        {r.status === 'Planned' && !back && can.approve && <>
          <Button size="sm" disabled={busy} onClick={() => onApprove(r)}><CheckCircle2 size={13} />Approve</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onCancel(r)}><XCircle size={13} />Reject</Button>
        </>}
        {r.status === 'Planned' && !back && !can.approve && <span className="text-xs text-charcoal/55">Waiting for the HR Admin to approve</span>}
        {open && <>
          <Link to={`${HR_PAGES.posts}?new=1&request=${r.id}`}><Button size="sm"><Send size={13} />Post this job</Button></Link>
          <Link to={`${HR_PAGES.candidates}?new=1&request=${r.id}`}><Button size="sm" variant="outline"><UserPlus size={13} />Add applicant</Button></Link>
        </>}
        {p.applicants > 0 && <Link to={`${HR_PAGES.candidates}?tab=all&request=${r.id}`}><Button size="sm" variant="outline"><Users size={13} />Applicants ({p.applicants})</Button></Link>}
        {r.status !== 'Cancelled' && !(back && !can.approve) && <Button size="sm" variant="ghost" onClick={() => onEdit(r)}><Pencil size={13} />Edit</Button>}
        <DeleteRecord kind="request" id={r.id} name={r.role} onDeleted={onDeleted} />
      </div>
    </article>
  );
}

function RequestsTab() {
  const [params] = useSearchParams();
  const meta = useIntakeMeta();
  const { data, error, reload } = useLoad('/hr/intake/requests');
  const [form, setForm] = useState(params.get('new') === '1' ? { prefill: {} } : null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const highlight = params.get('request') || '';
  useEffect(() => {
    if (highlight && data) document.getElementById(`request-${highlight}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [highlight, data]);

  const act = async (path, message) => {
    setBusy(true); setActionError(''); setNotice('');
    try { await api.post(path); setNotice(message); reload(); refreshHrNavCounts(); } catch (err) { setActionError(errorText(err)); } finally { setBusy(false); }
  };
  // Live: the HR Admin's answer (approved, sent back, rejected) shows here without a page refresh.
  useHrLive(() => { reload(); }, ['manpower']);
  // Rejected by the HR Admin and not read yet: shown with the reason until HR marks them as read.
  const rejected = useMemo(() => (data?.requests || []).filter((r) => r.review?.state === 'rejected' && !r.review.seen), [data]);
  const cards = useMemo(() => (data?.requests || []).filter((r) => r.status !== 'Cancelled').sort((a, b) => (ORDER[a.status] ?? 5) - (ORDER[b.status] ?? 5)), [data]);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading>Loading manpower requests...</Loading>;
  const { stats, suggestions, can } = data;
  const columns = [
    { key: 'role', label: 'Role', render: (r) => <span className="font-semibold">{r.role}</span> },
    { key: 'roleFamilyName', label: 'Role family' },
    { key: 'department', label: 'Department' },
    { key: 'positions', label: 'Positions', align: 'right' },
    { key: 'reason', label: 'Why needed' },
    { key: 'priority', label: 'Priority' },
    { key: 'status', label: 'Status', render: (r) => (r.review?.state === 'rejected' ? <span className="block"><Badge tone="danger">Rejected</Badge>{r.review.note && <span className="mt-0.5 block max-w-[240px] whitespace-normal text-xs text-charcoal/60">{r.review.note}</span>}</span> : r.status === 'Planned' && r.review?.state === 'changes' ? <Badge tone="orange">Changes asked</Badge> : <RequestPill status={r.status} />) },
    { key: 'raisedOn', label: 'Raised on', render: (r) => formatDay(r.raisedOn) },
    { key: 'neededBy', label: 'Needed by', render: (r) => formatDay(r.neededBy) },
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Positions open" value={stats.positionsOpen} hint="Approved and open, not yet filled" icon={Briefcase} />
        <StatTile label="Waiting approval" value={stats.waitingApproval} hint="Planned requests" icon={ClipboardList} alert={stats.waitingApproval > 0} />
        <StatTile label="Filled this year" value={stats.filledThisYear} hint="Requests closed as filled" icon={CheckCircle2} />
        <StatTile label="Applicants in process" value={stats.applicantsInProcess} hint="New to Offer" icon={Users} to={`${HR_PAGES.candidates}?tab=pipeline`} />
      </div>

      {notice && <Notice tone="good">{notice}</Notice>}
      {actionError && <Notice tone="error">{actionError}</Notice>}

      {suggestions.length > 0 && (
        <Panel title="Suggested hiring needs" hint="From exits in progress. (A forecast from lead volume comes once the Sales system is connected.)">
          <ul className="space-y-2">
            {suggestions.map((s) => (
              <li key={s.reason} className="flex flex-col gap-2 rounded-xl border border-[#D8E3DC] bg-[#EFF4F0] px-3.5 py-3 sm:flex-row sm:items-center">
                <Lightbulb size={16} aria-hidden="true" className="shrink-0 text-teal-700" />
                <span className="min-w-0 flex-1 text-sm"><b>{s.role} × {s.positions}</b><span className="block text-xs text-charcoal/65">{s.reason}</span></span>
                <Button size="sm" variant="outline" onClick={() => setForm({ prefill: { ...s, priority: 'High' } })}>Create request</Button>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {rejected.length > 0 && (
        <Panel title={`Rejected by the HR Admin (${rejected.length})`} hint="Read the reason. It leaves this box when you mark it as read; the request stays in the table below.">
          <ul className="space-y-2">
            {rejected.map((r) => (
              <li key={r.id} className="flex flex-col gap-2 rounded-xl border border-[#F0C9C5] bg-[#FDECEA] px-3.5 py-3 sm:flex-row sm:items-center">
                <XCircle size={16} aria-hidden="true" className="shrink-0 text-[#B42318]" />
                <span className="min-w-0 flex-1 text-sm text-[#7A1C14]"><b>{r.role} × {r.positions}</b><span className="block whitespace-pre-line text-[13px]">{r.review.note || 'No reason was written.'}</span><span className="block text-xs opacity-75">{r.review.byName || 'HR Admin'}{r.review.at ? ` · ${formatStamp(r.review.at)}` : ''}</span></span>
                {!can.approve && <Button size="sm" variant="outline" disabled={busy} onClick={() => act(`/hr/intake/requests/${r.id}/seen`, `Marked as read: ${r.role}`)}><CheckCircle2 size={13} />I have read it</Button>}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel title="Requests and their pipeline" hint="Each request from approval to joining." action={<Button size="sm" onClick={() => setForm({ prefill: {} })}><Plus size={14} />New request</Button>}>
        {cards.length ? <div className="grid gap-3 md:grid-cols-2">{cards.map((r) => (
          <RequestCard key={r.id} request={r} can={can} busy={busy} highlight={r.id === highlight}
            onApprove={(x) => act(`/hr/intake/requests/${x.id}/approve`, `${x.role} approved. Post the job next.`)}
            onCancel={(x) => act(`/hr/intake/requests/${x.id}/cancel`, `${x.role} rejected.`)}
            onResend={(x) => act(`/hr/intake/requests/${x.id}/resubmit`, `${x.role} sent again. It waits for the HR Admin's approval.`)}
            onEdit={(x) => setForm({ request: x })} onDeleted={(message) => { setNotice(message); reload(); }} />
        ))}</div> : <Empty>No requests yet. Raise one when a position is needed.</Empty>}
      </Panel>

      <Panel title="All manpower requests" hint="Including cancelled ones.">
        <DataTable columns={columns} rows={data.requests} onRowClick={(r) => r.status !== 'Cancelled' && setForm({ request: r })} empty="No requests yet." />
      </Panel>

      <Panel title="How hiring needs are decided">
        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-charcoal/80">
          <li>A manager raises a request with the reason: growth, replacement or new service.</li>
          <li>HR checks the budget and current team capacity, then the HR Admin (or the owner) approves, sends it back with what to change, or rejects it with the reason.</li>
          <li>HR picks or writes the JD, opens the request and posts the job.</li>
          <li>When the offer is accepted and the person joins, the request is marked Filled.</li>
        </ol>
      </Panel>

      {form && <RequestForm request={form.request} prefill={form.prefill} meta={meta} onClose={() => setForm(null)}
        onSaved={() => { setForm(null); setNotice(form.request ? (form.request.review?.state === 'changes' && form.request.status === 'Planned' ? 'Request saved. When the changes are done, press "Changes done, send again" on its card.' : 'Request saved.') : 'Request raised. It now waits for the HR Admin\'s approval.'); reload(); }} />}
    </div>
  );
}

// What to say after a JD is saved: with a PDF, how big it is now (and how big it came, when it got smaller).
const jdSavedText = (body) => {
  const up = body?.upload;
  if (!up) return 'Job description saved.';
  return up.size < up.was ? `Job description saved. PDF compressed from ${fileSize(up.was)} to ${fileSize(up.size)}.` : `Job description saved. PDF uploaded (${fileSize(up.size)}).`;
};

function JdsTab() {
  const { data, error, reload } = useLoad('/hr/intake/jds');
  const [form, setForm] = useState(null);
  const [notice, setNotice] = useState('');
  const [problem, setProblem] = useState('');
  const [pdfForm, setPdfForm] = useState(false);
  const [reading, setReading] = useState(null);
  const [showArchived, setShowArchived] = useState(false);
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading>Loading job descriptions...</Loading>;
  const jds = data.jds.filter((j) => showArchived || !j.archived);
  const archived = data.jds.filter((j) => j.archived).length;
  const copy = async (jd) => { setProblem(''); setNotice((await copyText(jd.postText)) ? `Job post for ${jd.title} copied. Paste it on the job site.` : 'Copying did not work in this browser. Select the text and copy it.'); };
  const download = async (jd) => {
    setProblem(''); setNotice('');
    try { await downloadJdPdf(jd); } catch { setProblem(`The PDF of ${jd.title} could not be downloaded. Check the connection and try again.`); }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => setForm({})}><Plus size={14} />Add JD</Button>
        <Button size="sm" variant="outline" onClick={() => setPdfForm(true)}><Upload size={14} />Add JD as PDF</Button>
        {archived > 0 && <Button size="sm" variant="ghost" onClick={() => setShowArchived((v) => !v)}>{showArchived ? 'Hide archived' : `Show archived (${archived})`}</Button>}
      </div>
      {notice && <Notice tone="good">{notice}</Notice>}
      {problem && <Notice tone="error">{problem}</Notice>}
      {!jds.length && <Empty>No job descriptions. Add one.</Empty>}
      <div className="grid gap-4 lg:grid-cols-2">
        {jds.map((jd) => (
          <article key={jd.id} className={`flex flex-col gap-2.5 rounded-[14px] border border-[#E8DFCB] bg-white p-4 shadow-card ${jd.archived ? 'opacity-60' : ''}`}>
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-display text-[15px] font-bold text-charcoal">{jd.title}</h3>
              <div className="flex shrink-0 items-center gap-1.5">
                <Badge tone="teal">{jd.roleFamilyName}</Badge>
                {jd.archived && <Badge tone="inactive">Archived</Badge>}
                <Button size="sm" variant="ghost" onClick={() => setForm({ jd })}><Pencil size={13} />Edit</Button>
                <DeleteRecord kind="jd" id={jd.id} name={jd.title} onDeleted={(message) => { setNotice(message); reload(); }} />
              </div>
            </div>
            {jd.purpose && <p className="text-sm text-charcoal/80">{jd.purpose}</p>}
            {jd.responsibilities && (
              <div className="text-sm"><p className="font-semibold text-charcoal">Responsibilities</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-charcoal/80">{jd.responsibilities.split('\n').filter(Boolean).map((line) => <li key={line}>{line}</li>)}</ul>
              </div>
            )}
            {jd.skills && <p className="text-sm text-charcoal/80"><b className="text-charcoal">Skills:</b> {jd.skills}</p>}
            {jd.kras && <p className="text-sm text-charcoal/80"><b className="text-charcoal">KRAs and KPIs:</b> {jd.kras}</p>}
            {jd.notes && <p className="text-xs text-charcoal/60">{jd.notes}</p>}
            {jd.hasPdf && (
              <button type="button" onClick={() => setReading(jd)} className="flex w-full items-center gap-2.5 rounded-lg border border-[#E8DFCB] bg-offwhite-100 px-3 py-2.5 text-left transition hover:border-sage focus:outline-none focus-visible:ring-2 focus-visible:ring-sage/30">
                <FileText size={20} aria-hidden="true" className="shrink-0 text-[#B42318]" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-charcoal">{jd.pdfName}</span>
                  <span className="block truncate text-xs text-charcoal/55">PDF · {fileSize(jd.pdfSize)}{jd.pdfByName ? ` · uploaded by ${jd.pdfByName}` : ''}{jd.pdfAt ? ` · ${formatStamp(jd.pdfAt)}` : ''}</span>
                </span>
              </button>
            )}
            <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
              {jd.hasPdf && <Button size="sm" onClick={() => setReading(jd)}><Eye size={13} />Read PDF</Button>}
              {jd.hasPdf && <Button size="sm" variant="outline" onClick={() => download(jd)}><Download size={13} />Download PDF</Button>}
              {jdHasText(jd) && <Button size="sm" variant="outline" onClick={() => copy(jd)}><Copy size={13} />Copy job post</Button>}
              {!jd.hasPdf && <Button size="sm" variant="ghost" onClick={() => setForm({ jd })}><Upload size={13} />Upload PDF</Button>}
            </div>
          </article>
        ))}
      </div>
      {form && <JdForm jd={form.jd} onClose={() => setForm(null)} onSaved={(body) => { setForm(null); setProblem(''); setNotice(jdSavedText(body)); reload(); }} />}
      {pdfForm && <JdPdfForm onClose={() => setPdfForm(false)} onSaved={(body) => { setPdfForm(false); setProblem(''); setNotice(jdSavedText(body)); reload(); }} />}
      {reading && <JdPdfViewer jd={reading} onClose={() => setReading(null)} />}
    </div>
  );
}

// Manpower & JDs (sample: hrplan): the positions the business needs, and the job descriptions.
export default function ManpowerJds() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const tab = params.get('tab') === 'jds' ? 'jds' : 'requests';
  // Switching tabs drops the other filters in the address (?request=, ?new=).
  const setTab = (key) => navigate(`?tab=${key}`, { replace: true });
  return (
    <div className="space-y-5">
      <JourneyBar kind="hire" current="manpower" />
      <PageHeader title="Manpower & JDs" icon={Briefcase}>Every opening starts here: a request with the reason, approved by the HR Admin, then posted with its job description.</PageHeader>
      <Tabs tabs={[{ key: 'requests', label: 'Manpower requests' }, { key: 'jds', label: 'Job descriptions' }]} value={tab} onChange={setTab} />
      {tab === 'requests' ? <RequestsTab /> : <JdsTab />}
    </div>
  );
}
