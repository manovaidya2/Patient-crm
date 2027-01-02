import { useState } from 'react';
import { Activity, ChevronLeft, ChevronRight } from 'lucide-react';
import Button from '../../../components/ui/Button.jsx';
import { DataTable, Field, Loading, Notice, PageHeader, Panel, inputClass } from '../../components/HrUi.jsx';
import { useLoad, when } from './opsUi.jsx';

const areaName = (area) => String(area || '').replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

// Activity Log (Admin panel): everything done in HR, who did it and when (server time), newest first.
export default function ActivityLog() {
  const [filter, setFilter] = useState({ area: '', by: '', from: '', to: '', page: 1 });
  const params = Object.fromEntries(Object.entries(filter).filter(([, v]) => v !== '' && v !== null));
  const { data, error } = useLoad('/hr/ops/activity', params);
  const set = (key) => (event) => setFilter({ ...filter, [key]: event.target.value, page: 1 });

  return (
    <div className="space-y-5">
      <PageHeader title="Activity Log" icon={Activity} eyebrow="Admin panel">Every change in the HR system, with the person who made it and the time. Nothing here can be edited or removed.</PageHeader>
      {error && <Notice tone="error">{error}</Notice>}
      {!data && !error && <Loading>Loading the activity...</Loading>}
      {data && (
        <>
          <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <Panel title="Contribution, last 7 days">
              <DataTable rows={data.contribution} empty="Nothing in the last 7 days." columns={[
                { key: 'name', label: 'Person', render: (r) => <><span className="font-semibold">{r.name}</span>{r.level && <span className="block text-xs text-charcoal/55">{r.level}</span>}</> },
                { key: 'count', label: 'Changes', align: 'right' },
                { key: 'areas', label: 'Areas', align: 'right' },
              ]} />
            </Panel>
            <Panel title="Filter">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Area"><select className={inputClass} value={filter.area} onChange={set('area')}><option value="">All areas</option>{data.areas.map((a) => <option key={a} value={a}>{areaName(a)}</option>)}</select></Field>
                <Field label="Person"><select className={inputClass} value={filter.by} onChange={set('by')}><option value="">Everyone</option>{data.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
                <Field label="From"><input className={inputClass} type="date" value={filter.from} onChange={set('from')} /></Field>
                <Field label="To"><input className={inputClass} type="date" value={filter.to} onChange={set('to')} /></Field>
              </div>
            </Panel>
          </div>
          <Panel title="Activity" hint={`${data.total} change${data.total === 1 ? '' : 's'}${data.pages > 1 ? `, page ${data.page} of ${data.pages}` : ''}`}
            action={data.pages > 1 && (
              <span className="flex gap-1.5">
                <Button size="sm" variant="outline" disabled={data.page <= 1} onClick={() => setFilter({ ...filter, page: data.page - 1 })} aria-label="Newer"><ChevronLeft size={14} /></Button>
                <Button size="sm" variant="outline" disabled={data.page >= data.pages} onClick={() => setFilter({ ...filter, page: data.page + 1 })} aria-label="Older"><ChevronRight size={14} /></Button>
              </span>
            )}>
            <DataTable rows={data.items} empty="Nothing matches these filters." columns={[
              { key: 'at', label: 'When', render: (a) => <span className="whitespace-nowrap">{when(a.at)}</span> },
              { key: 'by', label: 'Who', render: (a) => <><span className="font-semibold">{a.byName || '—'}</span>{a.byLevel && <span className="block text-xs text-charcoal/55">{a.byLevel}</span>}</> },
              { key: 'action', label: 'Did', render: (a) => <span className="rounded-full bg-[#E9EFE9] px-2 py-0.5 text-[11px] font-bold text-sage">{a.action || 'Changed'}</span> },
              { key: 'area', label: 'Area', render: (a) => areaName(a.area) },
              { key: 'text', label: 'Item' },
            ]} />
          </Panel>
        </>
      )}
    </div>
  );
}
