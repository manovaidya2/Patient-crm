import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, ChevronRight, ClipboardCheck, Eye, FileText, Undo2, XCircle } from 'lucide-react';
import api from '../../../api/axios.js';
import { refreshHrNavCounts, useHrLive } from '../../useHrLive.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { formatStamp } from '../../constants.js';
import { errorText } from '../../useHr.js';
import { Empty, Field, Loading, Notice, PageHeader, Tabs, inputClass } from '../../components/HrUi.jsx';
import { linkOf } from '../core/HrDashboard.jsx';
import { KINDS, kindOf } from './approvalKinds.js';
import ProbationReport from '../joining/ProbationReport.jsx';

// How each answer of the HR Admin reads. 'back' = sent back to HR with what to change (it waits for HR, then comes
// again); 'reject' = turned down with the reason.
const NOTE = {
  back: { title: 'Send back for changes', label: 'What should HR change', hint: 'HR sees this note on My Requests and on the record, makes the changes and sends it to you again.', button: 'Send back to HR', done: 'Sent back to HR for changes', variant: 'primary' },
  reject: { title: 'Reject', label: 'Why', hint: 'HR sees this reason on My Requests.', button: 'Reject', done: 'Rejected', variant: 'danger' },
};
// Which answers a waiting item takes. A payroll's "reject" already is a send-back (the run returns to draft).
const pathsOf = (item) => ({ approve: item.approvePath || '', back: item.sendBackPath || (item.rejectLabel ? item.rejectPath : '') || '', reject: item.rejectLabel ? '' : item.rejectPath || '' });
const detailsLabel = (item) => (item.reportPath ? 'View full report' : item.details?.jdAsked ? (item.details.jd ? 'View details and JD' : 'View details (no JD attached)') : 'View details');
const STATE = { changes: { label: 'Changes asked', tone: 'orange' }, rejected: { label: 'Rejected', tone: 'danger' } };

// The job description of a hiring request, as the HR Admin reads it before deciding.
function JdBlock({ jd }) {
  return (
    <section className="rounded-xl border border-[#E8DFCB] bg-white p-4">
      <p className="flex flex-wrap items-center gap-2"><FileText size={16} className="shrink-0 text-sage" aria-hidden="true" /><span className="font-display text-[15px] font-bold text-charcoal">Job description: {jd.title}</span><Badge tone="teal">{jd.roleFamily}</Badge></p>
      {!jd.attached && <p className="mt-2 rounded-lg bg-[#FDF4E3] px-3 py-2 text-[12.5px] text-[#6B4E16]">HR did not attach a JD to this request. This is the JD of the same role family from the JD library. Ask HR to attach the right one if it is different.</p>}
      <div className="mt-3 space-y-3 text-[13.5px] leading-relaxed text-charcoal/85">
        {jd.purpose && <div><p className="text-[11px] font-bold uppercase tracking-[0.1em] text-charcoal/45">Purpose of the role</p><p className="whitespace-pre-line">{jd.purpose}</p></div>}
        {jd.responsibilities.length > 0 && <div><p className="text-[11px] font-bold uppercase tracking-[0.1em] text-charcoal/45">Responsibilities</p><ul className="mt-1 list-disc space-y-1 pl-5">{jd.responsibilities.map((line) => <li key={line}>{line}</li>)}</ul></div>}
        {jd.skills && <div><p className="text-[11px] font-bold uppercase tracking-[0.1em] text-charcoal/45">Skills</p><p className="whitespace-pre-line">{jd.skills}</p></div>}
        {jd.kras && <div><p className="text-[11px] font-bold uppercase tracking-[0.1em] text-charcoal/45">KRAs and KPIs</p><p className="whitespace-pre-line">{jd.kras}</p></div>}
        {jd.notes && <div><p className="text-[11px] font-bold uppercase tracking-[0.1em] text-charcoal/45">Salary range and notes</p><p className="whitespace-pre-line">{jd.notes}</p></div>}
      </div>
    </section>
  );
}

// Approvals (Admin panel): everything that waits for the HR Admin / Super Admin, by kind, and every decision taken.
export default function Approvals() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'all';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [noting, setNoting] = useState(null); // { item, mode: 'back' | 'reject', note }
  const [openKey, setOpenKey] = useState(''); // the request whose details are open

  const load = useCallback(() => api.get('/hr/admin/approvals', { skipCache: true })
    .then(({ data: body }) => { setData(body); setError(''); })
    .catch((err) => setError(errorText(err, 'Approvals could not be loaded. Check the connection and reload.'))), []);
  useEffect(() => { load(); }, [load]);
  // Live: a new request from HR shows here without a page refresh.
  useHrLive(() => { load(); });

  const counts = useMemo(() => {
    const map = {};
    (data?.pending || []).forEach((item) => { map[item.kind] = (map[item.kind] || 0) + 1; });
    return map;
  }, [data]);

  // answer: 'approve' | 'back' (send back to HR for changes, with a note) | 'reject' (with the reason).
  const decide = async (item, answer, note = '') => {
    const key = `${item.kind}-${item.id}`;
    setBusy(key); setNotice(''); setError('');
    try {
      await api.post(pathsOf(item)[answer].replace(/^\/api/, ''), note ? { note, reason: note } : {});
      setNotice(`${answer === 'approve' ? 'Approved' : NOTE[answer].done}: ${item.title}`);
      setNoting(null);
      setOpenKey('');
      await load();
      refreshHrNavCounts();
    } catch (err) { setError(errorText(err, 'This could not be saved. Open it and decide there.')); } finally { setBusy(''); }
  };

  if (!data && error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading>Loading approvals...</Loading>;
  const pending = data.pending.filter((item) => tab === 'all' || item.kind === tab);
  const returned = data.returned || [];
  const listing = tab !== 'decided' && tab !== 'returned';
  // The open request, read from the fresh list (it closes by itself once it is decided or gone).
  const opened = openKey ? data.pending.find((item) => `${item.kind}-${item.id}` === openKey) || null : null;
  const tabs = [
    { key: 'all', label: 'All waiting', count: data.pending.length, alert: data.pending.length > 0 },
    ...KINDS.map((k) => ({ key: k.key, label: k.label, count: counts[k.key] || 0 })),
    { key: 'returned', label: 'With HR (sent back)', count: returned.length },
    { key: 'decided', label: 'Decided' },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="Approvals" icon={ClipboardCheck} eyebrow="Admin panel">Everything that waits for your decision: hiring requests, paid ads, payroll, full and final, salary changes, probation and performance. HR prepares; you approve, send it back to HR for changes with a note, or reject it.</PageHeader>
      <Tabs value={tab} onChange={(key) => setParams(key === 'all' ? {} : { tab: key }, { replace: true })} tabs={tabs} />
      {notice && <Notice tone="good">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}

      {listing && (pending.length === 0 ? <Empty>Nothing waiting here. HR is up to date.</Empty> : (
        <ul className="space-y-2.5">
          {pending.map((item) => {
            const key = `${item.kind}-${item.id}`;
            const kind = kindOf(item.kind);
            const paths = pathsOf(item);
            return (
              <li key={key} className="flex flex-col gap-3 rounded-[14px] border border-[#E8DFCB] bg-white p-4 shadow-card lg:flex-row lg:items-center">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${kind.dot}`} aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-charcoal/45">{kind.label}</p>
                    <p className="text-sm font-bold text-charcoal">{item.title}</p>
                    {item.detail && <p className="text-[13px] text-charcoal/65">{item.detail}</p>}
                    {linkOf(item.link) && <Link to={linkOf(item.link)} className="mt-1 inline-flex items-center gap-0.5 rounded text-[12px] font-bold text-sage outline-none hover:underline focus-visible:ring-2 focus-visible:ring-sage/50">Open its page<ChevronRight size={13} aria-hidden="true" /></Link>}
                  </div>
                </div>
                <span className="flex flex-wrap gap-2 lg:justify-end">
                  <Button size="sm" variant="ghost" onClick={() => { setNotice(''); setError(''); setOpenKey(key); }}><Eye size={13} />{detailsLabel(item)}</Button>
                  {paths.back && <Button size="sm" variant="outline" disabled={busy === key} onClick={() => setNoting({ item, mode: 'back', note: '' })}><Undo2 size={13} />Send back for changes</Button>}
                  {paths.reject && <Button size="sm" variant="outline" disabled={busy === key} onClick={() => setNoting({ item, mode: 'reject', note: '' })}><XCircle size={13} />Reject</Button>}
                  {paths.approve && <Button size="sm" disabled={busy === key} onClick={() => decide(item, 'approve')}><CheckCircle2 size={13} />{busy === key ? 'Saving...' : 'Approve'}</Button>}
                  {!paths.approve && <span className="self-center text-xs text-charcoal/50">Decide on its page</span>}
                </span>
              </li>
            );
          })}
        </ul>
      ))}

      {tab === 'returned' && (returned.length === 0 ? <Empty>Nothing is with HR for changes right now.</Empty> : (
        <ul className="space-y-2.5">
          {returned.map((item) => (
            <li key={`${item.kind}-${item.id}`} className="rounded-[14px] border border-[#E8DFCB] bg-white p-4 shadow-card">
              <p className="flex flex-wrap items-center gap-2"><span className={`h-2.5 w-2.5 shrink-0 rounded-full ${kindOf(item.kind).dot}`} aria-hidden="true" /><span className="text-[11px] font-bold uppercase tracking-wide text-charcoal/45">{kindOf(item.kind).label}</span><Badge tone={STATE[item.state]?.tone || 'default'}>{item.state === 'rejected' ? 'Rejected, HR has not read it yet' : 'With HR for changes'}</Badge></p>
              <p className="mt-1 text-sm font-bold text-charcoal">{item.title}</p>
              {item.note && <p className="mt-1.5 whitespace-pre-line rounded-lg bg-[#FDF4E3] px-3 py-2 text-[13px] text-[#6B4E16]"><b>{item.state === 'rejected' ? 'Reason: ' : 'Changes asked: '}</b>{item.note}</p>}
              <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-charcoal/55"><span>{item.byName || 'HR Admin'} · {formatStamp(item.at)}</span>{linkOf(item.link) && <Link to={linkOf(item.link)} className="font-bold text-sage hover:underline">Open its page</Link>}</p>
            </li>
          ))}
        </ul>
      ))}

      {tab === 'decided' && (data.decided.length === 0 ? <Empty>No decision recorded yet.</Empty> : (
        <ol className="divide-y divide-[#F0E8D8] overflow-hidden rounded-[14px] border border-[#E8DFCB] bg-white shadow-card">
          {data.decided.map((d) => (
            <li key={d.id} className="flex items-start gap-3 px-4 py-3">
              {d.good ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-[#2F7D55]" aria-label="Approved" /> : <XCircle size={16} className="mt-0.5 shrink-0 text-[#B42318]" aria-label="Rejected" />}
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2"><span className="text-sm font-bold text-charcoal">{d.action}</span><Badge tone="default">{kindOf(d.kind).label === 'Other' ? d.area : kindOf(d.kind).label}</Badge></span>
                <span className="block text-[13px] text-charcoal/70">{d.text}</span>
                <span className="block text-xs text-charcoal/50">{d.byName || 'Unknown'} · {formatStamp(d.at)}</span>
              </span>
            </li>
          ))}
        </ol>
      ))}

      <Modal open={Boolean(opened) && !noting} onClose={() => !busy && setOpenKey('')} title={opened ? `${kindOf(opened.kind).label}: ${opened.title}` : ''} className={opened?.reportPath ? 'max-w-4xl' : 'max-w-2xl'}>
        {opened && (
          <div className="space-y-4">
            {opened.detail && <p className="text-[13.5px] text-charcoal/75">{opened.detail}</p>}
            {opened.details?.rows?.length > 0 && (
              <dl className="grid gap-x-6 gap-y-2.5 rounded-xl border border-[#E8DFCB] bg-white p-4 sm:grid-cols-2">
                {opened.details.rows.map((row) => (
                  <div key={row.label} className={row.value.length > 60 ? 'sm:col-span-2' : ''}>
                    <dt className="text-[11px] font-bold uppercase tracking-[0.1em] text-charcoal/45">{row.label}</dt>
                    <dd className="whitespace-pre-line text-[13.5px] text-charcoal">{row.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {opened.details?.jd && <JdBlock jd={opened.details.jd} />}
            {opened.details?.jdAsked && !opened.details.jd && <Notice tone="warn">No job description is attached to this request, and the JD library has none for this role family. Send it back to HR and ask for the JD before you approve.</Notice>}
            {opened.reportPath && <ProbationReport path={opened.reportPath} />}
            {!opened.details && !opened.reportPath && <Notice>The full record is on its page. Use "Open its page" to read it before deciding.</Notice>}
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex flex-wrap justify-end gap-2 border-t border-cardline pt-4">
              {linkOf(opened.link) && <Link to={linkOf(opened.link)} className="mr-auto"><Button variant="ghost">Open its page</Button></Link>}
              <Button variant="outline" onClick={() => setOpenKey('')} disabled={Boolean(busy)}>Close</Button>
              {pathsOf(opened).back && <Button variant="outline" disabled={Boolean(busy)} onClick={() => setNoting({ item: opened, mode: 'back', note: '' })}><Undo2 size={14} />Send back for changes</Button>}
              {pathsOf(opened).reject && <Button variant="outline" disabled={Boolean(busy)} onClick={() => setNoting({ item: opened, mode: 'reject', note: '' })}><XCircle size={14} />Reject</Button>}
              {pathsOf(opened).approve && <Button disabled={Boolean(busy)} onClick={() => decide(opened, 'approve')}><CheckCircle2 size={14} />{busy ? 'Saving...' : 'Approve'}</Button>}
            </div>
          </div>
        )}
      </Modal>

      <Modal open={Boolean(noting)} onClose={() => !busy && setNoting(null)} title={noting ? `${NOTE[noting.mode].title}: ${noting.item.title}` : ''}>
        {noting && (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); decide(noting.item, noting.mode, noting.note.trim()); }}>
            <Field label={NOTE[noting.mode].label} required hint={NOTE[noting.mode].hint}><textarea required autoFocus className={`${inputClass} min-h-[90px]`} minLength={3} maxLength={500} value={noting.note} onChange={(e) => setNoting({ ...noting, note: e.target.value })} /></Field>
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => setNoting(null)} disabled={Boolean(busy)}>Cancel</Button>
              <Button type="submit" variant={NOTE[noting.mode].variant} disabled={Boolean(busy)}>{busy ? 'Saving...' : NOTE[noting.mode].button}</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
