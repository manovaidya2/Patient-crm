import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, ClipboardCheck, XCircle } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { formatStamp } from '../../constants.js';
import { errorText } from '../../useHr.js';
import { Empty, Field, Loading, Notice, PageHeader, Tabs, inputClass } from '../../components/HrUi.jsx';
import { linkOf } from '../core/HrDashboard.jsx';

// The kinds of decision the HR Admin takes, in the order of the tabs.
export const KINDS = [
  { key: 'request', label: 'Hiring requests', dot: 'bg-[#3B7FA8]' },
  { key: 'ad', label: 'Hiring ads', dot: 'bg-[#5B6BC4]' },
  { key: 'payroll', label: 'Payroll', dot: 'bg-[#2F7D55]' },
  { key: 'fnf', label: 'Full & Final', dot: 'bg-[#D9A441]' },
  { key: 'increment', label: 'Salary changes', dot: 'bg-[#7A5BC4]' },
  { key: 'probation', label: 'Probation', dot: 'bg-[#C0762F]' },
  { key: 'pip', label: 'Performance', dot: 'bg-[#B42318]' },
];
const kindOf = (key) => KINDS.find((k) => k.key === key) || { key, label: 'Other', dot: 'bg-charcoal/40' };

// Approvals (Admin panel): everything that waits for the HR Admin / Super Admin, by kind, and every decision taken.
export default function Approvals() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'all';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [rejecting, setRejecting] = useState(null); // { item, note }

  const load = useCallback(() => api.get('/hr/admin/approvals', { skipCache: true })
    .then(({ data: body }) => { setData(body); setError(''); })
    .catch((err) => setError(errorText(err, 'Approvals could not be loaded. Check the connection and reload.'))), []);
  useEffect(() => { load(); }, [load]);

  const counts = useMemo(() => {
    const map = {};
    (data?.pending || []).forEach((item) => { map[item.kind] = (map[item.kind] || 0) + 1; });
    return map;
  }, [data]);

  const decide = async (item, approve, note = '') => {
    const key = `${item.kind}-${item.id}`;
    setBusy(key); setNotice(''); setError('');
    try {
      await api.post((approve ? item.approvePath : item.rejectPath).replace(/^\/api/, ''), note ? { note, reason: note } : {});
      setNotice(`${approve ? 'Approved' : 'Rejected'}: ${item.title}`);
      setRejecting(null);
      await load();
    } catch (err) { setError(errorText(err, 'This could not be saved. Open it and decide there.')); } finally { setBusy(''); }
  };

  if (!data && error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading>Loading approvals...</Loading>;
  const pending = data.pending.filter((item) => tab === 'all' || tab === 'decided' || item.kind === tab);
  const tabs = [
    { key: 'all', label: 'All waiting', count: data.pending.length, alert: data.pending.length > 0 },
    ...KINDS.map((k) => ({ key: k.key, label: k.label, count: counts[k.key] || 0 })),
    { key: 'decided', label: 'Decided' },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="Approvals" icon={ClipboardCheck} eyebrow="Admin panel">Everything that waits for your decision: hiring requests, paid ads, payroll, full and final, salary changes, probation and performance. HR prepares; you approve.</PageHeader>
      <Tabs value={tab} onChange={(key) => setParams(key === 'all' ? {} : { tab: key }, { replace: true })} tabs={tabs} />
      {notice && <Notice tone="good">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}

      {tab !== 'decided' && (pending.length === 0 ? <Empty>Nothing waiting here. HR is up to date.</Empty> : (
        <ul className="space-y-2.5">
          {pending.map((item) => {
            const key = `${item.kind}-${item.id}`;
            const kind = kindOf(item.kind);
            return (
              <li key={key} className="flex flex-col gap-3 rounded-[14px] border border-[#E8DFCB] bg-white p-4 shadow-card sm:flex-row sm:items-center">
                <span className="flex min-w-0 flex-1 items-start gap-3">
                  <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${kind.dot}`} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block text-[11px] font-bold uppercase tracking-wide text-charcoal/45">{kind.label}</span>
                    <span className="block text-sm font-bold text-charcoal">{item.title}</span>
                    {item.detail && <span className="block text-[13px] text-charcoal/65">{item.detail}</span>}
                  </span>
                </span>
                <span className="flex flex-wrap gap-2 sm:justify-end">
                  {linkOf(item.link) && <Link to={linkOf(item.link)}><Button size="sm" variant="ghost">Open</Button></Link>}
                  {item.rejectPath && <Button size="sm" variant="outline" disabled={busy === key} onClick={() => setRejecting({ item, note: '' })}><XCircle size={13} />Reject</Button>}
                  {item.approvePath && <Button size="sm" disabled={busy === key} onClick={() => decide(item, true)}><CheckCircle2 size={13} />{busy === key ? 'Saving...' : 'Approve'}</Button>}
                  {!item.approvePath && <span className="self-center text-xs text-charcoal/50">Decide on its page</span>}
                </span>
              </li>
            );
          })}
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

      <Modal open={Boolean(rejecting)} onClose={() => !busy && setRejecting(null)} title={`Reject: ${rejecting?.item.title || ''}`}>
        {rejecting && (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); decide(rejecting.item, false, rejecting.note); }}>
            <Field label="Why" required hint="HR sees this with the decision."><textarea required className={`${inputClass} min-h-[70px]`} maxLength={500} value={rejecting.note} onChange={(e) => setRejecting({ ...rejecting, note: e.target.value })} /></Field>
            <div className="flex justify-end gap-2 border-t border-cardline pt-4">
              <Button variant="outline" onClick={() => setRejecting(null)} disabled={Boolean(busy)}>Cancel</Button>
              <Button type="submit" variant="danger" disabled={Boolean(busy)}>{busy ? 'Saving...' : 'Reject'}</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
