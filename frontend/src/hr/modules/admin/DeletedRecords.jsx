import { useCallback, useEffect, useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import api from '../../../api/axios.js';
import Badge from '../../../components/ui/Badge.jsx';
import Button from '../../../components/ui/Button.jsx';
import { formatStamp } from '../../constants.js';
import { errorText } from '../../useHr.js';
import { Empty, Loading, Notice, PageHeader, Panel, Tabs } from '../../components/HrUi.jsx';

// Deleted records (Admin panel): everything the HR Admin deleted, with who, when and why. Each one can be put back as
// it was, with what was deleted along with it.
export default function DeletedRecords() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [tab, setTab] = useState('deleted');
  const load = useCallback(() => api.get('/hr/admin/deleted', { skipCache: true })
    .then(({ data: body }) => { setData(body); })
    .catch((err) => setError(errorText(err, 'Deleted records could not be loaded.'))), []);
  useEffect(() => { load(); }, [load]);
  const restore = async (row) => {
    setBusy(row.id); setError(''); setNotice('');
    try { const { data: body } = await api.post(`/hr/admin/deleted/${row.id}/restore`); setNotice(body.message); await load(); }
    catch (err) { setError(errorText(err, 'This could not be put back.')); } finally { setBusy(''); }
  };
  if (!data && error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading>Loading deleted records...</Loading>;
  const rows = tab === 'deleted' ? data.deleted : data.restored;

  return (
    <div className="space-y-4">
      <PageHeader title="Deleted records" icon={Trash2} eyebrow="Admin panel">Everything deleted in HR, with who deleted it, when and why. Nothing is lost: put a record back and it returns to its page as it was.</PageHeader>
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'deleted', label: 'Deleted', count: data.deleted.length }, { key: 'restored', label: 'Put back', count: data.restored.length }]} />
      {notice && <Notice tone="good">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      <Panel title={tab === 'deleted' ? 'Deleted' : 'Put back'} hint={`You can delete: ${data.kinds.map((k) => k.label.toLowerCase()).join(', ')}. The Delete button is on each record's own page.`}>
        {rows.length === 0 ? <Empty>{tab === 'deleted' ? 'Nothing is deleted.' : 'Nothing was put back yet.'}</Empty> : (
          <ul className="divide-y divide-[#F0E8D8]">
            {rows.map((row) => (
              <li key={row.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2"><Badge tone="default">{row.kindLabel}</Badge><span className="text-sm font-bold text-charcoal">{row.title}</span></p>
                  <p className="mt-0.5 text-[13px] text-charcoal/75"><b>Why: </b>{row.reason}{row.also.length > 0 && <span className="text-charcoal/55"> · with {row.also.join(', ')}</span>}</p>
                  <p className="text-xs text-charcoal/50">Deleted by {row.byName || 'Unknown'} · {formatStamp(row.at)}{row.restoredAt ? ` · put back by ${row.restoredByName || 'Unknown'} · ${formatStamp(row.restoredAt)}` : ''}</p>
                </div>
                {tab === 'deleted' && <Button size="sm" variant="outline" disabled={busy === row.id} onClick={() => restore(row)}><RotateCcw size={13} />{busy === row.id ? 'Putting back...' : 'Put back'}</Button>}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
