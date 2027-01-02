import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, ChevronRight, Clock, Inbox, Send, Undo2, XCircle } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import { formatStamp } from '../../constants.js';
import { errorText } from '../../useHr.js';
import { refreshHrNavCounts, useHrLive } from '../../useHrLive.js';
import { Empty, Loading, Notice, PageHeader, Panel, Tabs } from '../../components/HrUi.jsx';
import { kindOf } from '../admin/approvalKinds.js';
import { linkOf } from './HrDashboard.jsx';

// What HR does next with something the HR Admin sent back, when it has no "send again" button of its own.
const NEXT = {
  payroll: 'Open the payroll, correct it and verify it again. It then goes back to the HR Admin.',
  fnf: 'Open the exit, correct the full and final and send it for approval again.',
};

// One thing that came back from the HR Admin: what it is, the note, who and when, and what HR does next.
function ReturnedCard({ item, busy, onResend, onSeen }) {
  const kind = kindOf(item.kind);
  const rejected = item.state === 'rejected';
  const to = linkOf(item.link);
  return (
    <li className={`rounded-[14px] border bg-white p-4 shadow-card ${rejected ? 'border-[#F0C9C5]' : 'border-[#EBD3A2]'}`}>
      <p className="flex flex-wrap items-center gap-2">
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${kind.dot}`} aria-hidden="true" />
        <span className="text-[11px] font-bold uppercase tracking-wide text-charcoal/45">{kind.label}</span>
        <Badge tone={rejected ? 'danger' : 'orange'}>{rejected ? 'Rejected' : 'Changes asked'}</Badge>
      </p>
      <p className="mt-1 text-[15px] font-bold text-charcoal">{item.title}</p>
      <div className={`mt-2 rounded-lg px-3 py-2.5 ${rejected ? 'bg-[#FDECEA] text-[#7A1C14]' : 'bg-[#FDF4E3] text-[#6B4E16]'}`}>
        <p className="text-[11px] font-bold uppercase tracking-[0.1em] opacity-70">{rejected ? 'Reason' : 'What to change'}</p>
        <p className="whitespace-pre-line text-[13.5px] leading-relaxed">{item.note || (rejected ? 'No reason was written.' : 'No note was written. Ask the HR Admin what to change.')}</p>
      </div>
      <p className="mt-2 text-xs text-charcoal/55">{rejected ? 'Rejected' : 'Sent back'} by {item.byName || 'the HR Admin'}{item.at ? ` · ${formatStamp(item.at)}` : ''}</p>
      {!rejected && !item.resendPath && NEXT[item.kind] && <p className="mt-1 text-xs text-charcoal/65">{NEXT[item.kind]}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {to && <Link to={to}><Button size="sm" variant={rejected ? 'ghost' : 'outline'}>{rejected ? 'Open its page' : 'Open and fix'}<ChevronRight size={13} /></Button></Link>}
        {item.resendPath && <Button size="sm" disabled={busy} onClick={() => onResend(item)}><Send size={13} />{busy ? 'Saving...' : 'Changes done, send again'}</Button>}
        {item.seenPath && <Button size="sm" variant="outline" disabled={busy} onClick={() => onSeen(item)}><CheckCircle2 size={13} />{busy ? 'Saving...' : 'I have read it'}</Button>}
      </div>
    </li>
  );
}

// My Requests (HR panel): HR's side of the approvals. What the HR Admin sent back for changes or rejected (with the
// note), what still waits for the HR Admin, and the decisions taken. Live: it moves without a page refresh.
export default function MyRequests() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'returned';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(() => api.get('/hr/my-requests', { skipCache: true })
    .then(({ data: body }) => { setData(body); setError(''); })
    .catch((err) => setError(errorText(err, 'Your requests could not be loaded. Check the connection and reload.'))), []);
  useEffect(() => { load(); }, [load]);
  useHrLive(() => { load(); });

  const act = async (item, path, message) => {
    setBusy(`${item.kind}-${item.id}`); setNotice(''); setError('');
    try {
      await api.post(path);
      setNotice(message);
      await load();
      refreshHrNavCounts();
    } catch (err) { setError(errorText(err, 'This could not be saved. Try again.')); } finally { setBusy(''); }
  };

  if (!data && error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading>Loading your requests...</Loading>;
  const changes = data.returned.filter((item) => item.state === 'changes');
  const rejected = data.returned.filter((item) => item.state === 'rejected');
  const tabs = [
    { key: 'returned', label: 'Came back to you', count: data.returned.length, alert: data.returned.length > 0 },
    { key: 'waiting', label: 'Waiting for the HR Admin', count: data.waiting.length },
    { key: 'decided', label: 'Decided' },
  ];
  const card = (item) => (
    <ReturnedCard key={`${item.kind}-${item.id}`} item={item} busy={busy === `${item.kind}-${item.id}`}
      onResend={(x) => act(x, x.resendPath, `Sent again for approval: ${x.title}`)}
      onSeen={(x) => act(x, x.seenPath, `Marked as read: ${x.title}`)} />
  );

  return (
    <div className="space-y-5">
      <PageHeader title="My Requests" icon={Inbox}>What you sent to the HR Admin for approval: what came back for changes or was rejected (with the note), what is still waiting, and what was decided.</PageHeader>
      <Tabs value={tab} onChange={(key) => setParams(key === 'returned' ? {} : { tab: key }, { replace: true })} tabs={tabs} />
      {notice && <Notice tone="good">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}

      {tab === 'returned' && (data.returned.length === 0 ? <Empty>Nothing came back. The HR Admin has not sent anything back or rejected anything.</Empty> : (
        <div className="space-y-5">
          {changes.length > 0 && (
            <Panel title={<span className="inline-flex items-center gap-2"><Undo2 size={16} className="text-[#C2410C]" aria-hidden="true" />Changes asked ({changes.length})</span>} hint="Make the change the note asks for, then send it again. It stays here until you do.">
              <ul className="grid gap-3 lg:grid-cols-2">{changes.map(card)}</ul>
            </Panel>
          )}
          {rejected.length > 0 && (
            <Panel title={<span className="inline-flex items-center gap-2"><XCircle size={16} className="text-[#B42318]" aria-hidden="true" />Rejected ({rejected.length})</span>} hint="Read the reason. It leaves this list when you mark it as read; it stays in Decided.">
              <ul className="grid gap-3 lg:grid-cols-2">{rejected.map(card)}</ul>
            </Panel>
          )}
        </div>
      ))}

      {tab === 'waiting' && (data.waiting.length === 0 ? <Empty>Nothing is waiting for the HR Admin.</Empty> : (
        <ul className="space-y-2.5">
          {data.waiting.map((item) => (
            <li key={`${item.kind}-${item.id}`} className="flex flex-col gap-2 rounded-[14px] border border-[#E8DFCB] bg-white p-4 shadow-card sm:flex-row sm:items-center">
              <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 self-start rounded-full ${kindOf(item.kind).dot}`} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold uppercase tracking-wide text-charcoal/45">{kindOf(item.kind).label}</p>
                <p className="text-sm font-bold text-charcoal">{item.title}</p>
                {item.detail && <p className="text-[13px] text-charcoal/65">{item.detail}</p>}
              </div>
              <span className="flex flex-wrap items-center gap-2"><Badge tone="amber"><Clock size={11} aria-hidden="true" />Waiting for approval</Badge>{linkOf(item.link) && <Link to={linkOf(item.link)}><Button size="sm" variant="ghost">Open its page</Button></Link>}</span>
            </li>
          ))}
        </ul>
      ))}

      {tab === 'decided' && (data.decided.length === 0 ? <Empty>No decision recorded yet.</Empty> : (
        <ol className="divide-y divide-[#F0E8D8] overflow-hidden rounded-[14px] border border-[#E8DFCB] bg-white shadow-card">
          {data.decided.map((d) => (
            <li key={d.id} className="flex items-start gap-3 px-4 py-3">
              {d.good ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-[#2F7D55]" aria-label="Approved" /> : <XCircle size={16} className="mt-0.5 shrink-0 text-[#B42318]" aria-label="Not approved" />}
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2"><span className="text-sm font-bold text-charcoal">{d.action}</span><Badge tone="default">{kindOf(d.kind).label === 'Other' ? d.area : kindOf(d.kind).label}</Badge></span>
                <span className="block text-[13px] text-charcoal/70">{d.text}</span>
                <span className="block text-xs text-charcoal/50">{d.byName || 'Unknown'} · {formatStamp(d.at)}</span>
              </span>
            </li>
          ))}
        </ol>
      ))}
    </div>
  );
}
