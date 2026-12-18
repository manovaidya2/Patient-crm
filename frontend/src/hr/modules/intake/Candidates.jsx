import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Phone, Plus, Search, UsersRound, X } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import { CANDIDATE_STAGES, PIPELINE_STAGES, ROLE_FAMILIES, formatDay } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import { errorText } from '../../useHr.js';
import JourneyBar from '../../components/JourneyBar.jsx';
import { DataTable, Empty, Loading, Notice, PageHeader, Panel, Tabs, inputClass } from '../../components/HrUi.jsx';
import { CallForm, CandidateForm, FollowUpPill, StagePill, useIntakeMeta, useLoad } from './intakeUi.jsx';

const CLOSED = ['Joined (TRP)', 'Rejected', 'Dropped'];
const detailPath = (id) => `${HR_PAGES.candidates}/${id}`;

// The total interview score of a candidate (all rounds), coloured by the Advance / Hold bars of HR Settings.
function ScoreBadge({ pct, bars }) {
  if (pct == null) return null;
  const tone = pct >= (bars?.advance ?? 75) ? 'bg-[#E6F2EA] text-[#1F6B41]' : pct >= (bars?.hold ?? 60) ? 'bg-[#FBF0DC] text-[#7C5B2E]' : 'bg-[#FDE2E1] text-[#9F1D1D]';
  return <span title="Interview score, all rounds" className={`inline-flex rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${tone}`}>{pct}%</span>;
}
// Interview scores from the Interviews page (empty when it cannot be read).
function useScores() {
  const [data, setData] = useState({ scores: {} });
  useEffect(() => { let live = true; api.get('/hr/interviews/scores', { skipCache: true }).then(({ data: body }) => { if (live) setData(body); }).catch(() => {}); return () => { live = false; }; }, []);
  return data;
}

// The kanban of the nine main stages (sample: Pipeline).
function Pipeline({ candidates, today, busy, onMove, onCall, scores }) {
  const others = ['Hold', 'Rejected', 'Dropped'].map((stage) => `${stage} ${candidates.filter((c) => c.stage === stage).length}`).join(' · ');
  return (
    <div className="space-y-3">
      <div className="-mx-3 overflow-x-auto px-3 pb-2 sm:mx-0 sm:px-0">
        <div className="flex gap-3" style={{ minWidth: `${PIPELINE_STAGES.length * 236}px` }}>
          {PIPELINE_STAGES.map((stage, index) => {
            const list = candidates.filter((c) => c.stage === stage);
            return (
              <section key={stage} aria-label={stage} className="flex w-[224px] shrink-0 flex-col rounded-xl border border-[#E8DFCB] bg-offwhite-100/60">
                <h3 className="flex items-center justify-between gap-2 border-b border-[#E8DFCB] px-3 py-2.5 text-[12.5px] font-bold text-charcoal">
                  {stage}<span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-charcoal/70 ring-1 ring-[#E8DFCB]">{list.length}</span>
                </h3>
                <div className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto p-2">
                  {list.map((c) => (
                    <article key={c.id} className="rounded-lg border border-[#E8DFCB] bg-white p-2.5 shadow-card">
                      <div className="flex items-center justify-between gap-1.5"><Link to={detailPath(c.id)} className="min-w-0 truncate text-[13px] font-bold text-charcoal hover:text-teal-700">{c.name}</Link><ScoreBadge pct={scores?.scores?.[c.id]} bars={scores} /></div>
                      <p className="truncate text-[11.5px] text-charcoal/60">{[c.role || c.roleFamilyName, `${c.experienceYears || 0} yrs`, c.source].filter(Boolean).join(' · ')}</p>
                      {c.nextFollowUp && !CLOSED.includes(c.stage) && <div className="mt-1.5"><FollowUpPill day={c.nextFollowUp} today={today} label="Follow up " /></div>}
                      <div className="mt-2 flex items-center gap-1">
                        {index > 0 && stage !== 'Joined (TRP)' && <button type="button" disabled={busy} onClick={() => onMove(c, -1)} aria-label={`Move ${c.name} back`} title="Move back" className="rounded-md border border-cardline p-1 text-charcoal/60 hover:bg-offwhite-100 disabled:opacity-40"><ChevronLeft size={14} /></button>}
                        {index < PIPELINE_STAGES.length - 2 && <button type="button" disabled={busy} onClick={() => onMove(c, 1)} aria-label={`Move ${c.name} forward`} title="Move forward" className="rounded-md border border-cardline p-1 text-charcoal/60 hover:bg-offwhite-100 disabled:opacity-40"><ChevronRight size={14} /></button>}
                        {stage !== 'Joined (TRP)' && <button type="button" onClick={() => onCall(c)} className="ml-auto inline-flex items-center gap-1 rounded-md border border-cardline px-2 py-1 text-[11.5px] font-semibold text-sage hover:bg-offwhite-100"><Phone size={12} />Call</button>}
                      </div>
                    </article>
                  ))}
                  {!list.length && <p className="px-1 py-3 text-center text-[11.5px] text-charcoal/40">None</p>}
                </div>
              </section>
            );
          })}
        </div>
      </div>
      <p className="text-xs text-charcoal/55">Other: {others}. See them in All candidates. A candidate joins from Final Round & Offers.</p>
    </div>
  );
}

// Every candidate, searchable (sample: All candidates).
function AllCandidates({ candidates, today, filterBy, onClearFilter, scores }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [family, setFamily] = useState('');
  const [stage, setStage] = useState(filterBy ? '' : 'open');
  const [source, setSource] = useState('');
  const sources = useMemo(() => [...new Set(candidates.map((c) => c.source).filter(Boolean))].sort(), [candidates]);
  const rows = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return candidates.filter((c) => {
      if (family && c.roleFamily !== family) return false;
      if (stage === 'open' && CLOSED.includes(c.stage)) return false;
      if (stage && stage !== 'open' && c.stage !== stage) return false;
      if (source && c.source !== source) return false;
      const text = [c.name, c.phone, c.role, c.source, c.stage, c.location, c.email].join(' ').toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [candidates, query, family, stage, source]);
  const columns = [
    { key: 'name', label: 'Candidate', render: (c) => <span><b>{c.name}</b><span className="block text-xs text-charcoal/55">{[c.phone, c.location].filter(Boolean).join(' · ')}</span></span> },
    { key: 'role', label: 'Position', render: (c) => c.role || c.roleFamilyName },
    { key: 'stage', label: 'Stage', render: (c) => <StagePill stage={c.stage} /> },
    { key: 'nextFollowUp', label: 'Next follow-up', render: (c) => (c.nextFollowUp && !CLOSED.includes(c.stage) ? <FollowUpPill day={c.nextFollowUp} today={today} /> : '—') },
    { key: 'score', label: 'Interview', render: (c) => (scores?.scores?.[c.id] != null ? <ScoreBadge pct={scores.scores[c.id]} bars={scores} /> : '—') },
    { key: 'experienceYears', label: 'Experience', render: (c) => `${c.experienceYears || 0} yrs` },
    { key: 'source', label: 'Source' },
    { key: 'addedOn', label: 'Added', render: (c) => formatDay(String(c.addedOn || '').slice(0, 10)) },
  ];
  return (
    <div className="space-y-3">
      {filterBy && (
        <Notice action={<Button size="sm" variant="outline" onClick={onClearFilter}><X size={13} />Show all candidates</Button>}>
          Applicants for <b>{filterBy}</b>: {rows.length}
        </Notice>
      )}
      <div className="flex flex-col gap-2 rounded-[14px] border border-[#E8DFCB] bg-white p-3 shadow-card lg:flex-row lg:items-center">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search candidates</span>
          <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-charcoal/40" />
          <input className={`${inputClass} pl-9`} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, phone, position, source" />
        </label>
        <select aria-label="Position" className={`${inputClass} lg:w-52`} value={family} onChange={(e) => setFamily(e.target.value)}>
          <option value="">All positions</option>{ROLE_FAMILIES.map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}
        </select>
        <select aria-label="Stage" className={`${inputClass} lg:w-48`} value={stage} onChange={(e) => setStage(e.target.value)}>
          <option value="">All stages</option><option value="open">Open (in process)</option>{CANDIDATE_STAGES.map((s) => <option key={s}>{s}</option>)}
        </select>
        <select aria-label="Source" className={`${inputClass} lg:w-40`} value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">All sources</option>{sources.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      <DataTable columns={columns} rows={rows} onRowClick={(c) => navigate(detailPath(c.id))} empty={candidates.length ? 'No candidates match.' : 'No candidates yet. Add one.'} />
      <p className="text-xs text-charcoal/50">{rows.length} candidate{rows.length === 1 ? '' : 's'} · click a row to open</p>
    </div>
  );
}

// Follow-ups due today and overdue (sample: Follow-ups).
function FollowUps({ followUps, today, onCall }) {
  return (
    <Panel title="Follow-ups due" hint="Overdue first.">
      {!followUps.length && <Empty>No follow-ups due.</Empty>}
      <ul className="-my-1 divide-y divide-[#F0E8D8]">
        {followUps.map((c) => (
          <li key={c.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <Link to={detailPath(c.id)} className="font-bold text-charcoal hover:text-teal-700">{c.name}</Link>
              <p className="flex flex-wrap items-center gap-1.5 text-xs text-charcoal/60">{c.role || c.roleFamilyName} · <StagePill stage={c.stage} /> <FollowUpPill day={c.nextFollowUp} today={today} /></p>
            </div>
            <Button size="sm" onClick={() => onCall(c)}><Phone size={13} />Log call</Button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function CallLog({ calls, total, callsToday }) {
  const columns = [
    { key: 'date', label: 'Date', render: (c) => formatDay(c.date) },
    { key: 'candidateName', label: 'Candidate', render: (c) => <Link to={detailPath(c.candidate)} onClick={(e) => e.stopPropagation()} className="font-semibold text-charcoal hover:text-teal-700">{c.candidateName}</Link> },
    { key: 'outcome', label: 'Outcome' },
    { key: 'note', label: 'Note' },
    { key: 'nextFollowUp', label: 'Next', render: (c) => formatDay(c.nextFollowUp) || '—' },
    { key: 'byName', label: 'By' },
  ];
  return (
    <Panel title="Call log" hint={`${total} call${total === 1 ? '' : 's'} in all · ${callsToday} today${total > 100 ? ' · showing the latest 100' : ''}`}>
      <DataTable columns={columns} rows={calls} empty="No calls yet." />
      <p className="mt-2 text-xs text-charcoal/55">Call outcomes by day, and calls per recruiter, show how disciplined the follow-up is.</p>
    </Panel>
  );
}

const TAB_KEYS = ['pipeline', 'all', 'followups', 'calls'];

// Candidates (sample: hrcand): one pipeline for every source, follow-ups and the call log.
export default function Candidates() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const meta = useIntakeMeta();
  const { data, error, reload } = useLoad('/hr/intake/candidates');
  const scores = useScores();
  const requestFilter = params.get('request') || '';
  const postFilter = params.get('post') || '';
  const tab = TAB_KEYS.includes(params.get('tab')) ? params.get('tab') : (requestFilter || postFilter) && params.get('new') !== '1' ? 'all' : 'pipeline';
  const [adding, setAdding] = useState(params.get('new') === '1');
  const [calling, setCalling] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const setTab = (key) => { setNotice(null); navigate(`?tab=${key}`, { replace: true }); };

  const prefill = useMemo(() => {
    const post = meta?.posts?.find((p) => p.id === postFilter);
    const request = meta?.requests?.find((r) => r.id === (requestFilter || post?.request));
    return { request: request?.id || '', post: post?.id || '', role: post?.role || request?.role || '', roleFamily: request?.roleFamily || 'counsellor', source: post?.channel || 'Naukri' };
  }, [meta, requestFilter, postFilter]);

  const move = async (candidate, step) => {
    setBusy(true); setNotice(null);
    try { const { data: body } = await api.post(`/hr/intake/candidates/${candidate.id}/move`, { step }); setNotice({ tone: 'good', text: `${candidate.name} moved to ${body.stage}.` }); reload(); } catch (err) { setNotice({ tone: 'error', text: errorText(err) }); } finally { setBusy(false); }
  };

  if (error) return <Notice tone="error">{error}</Notice>;
  const candidates = data?.candidates || [];
  const filtered = requestFilter ? candidates.filter((c) => c.request === requestFilter) : postFilter ? candidates.filter((c) => c.post === postFilter) : candidates;
  const filterName = requestFilter ? `${meta?.requests?.find((r) => r.id === requestFilter)?.role || 'this request'} (request)`
    : postFilter ? (() => { const p = meta?.posts?.find((x) => x.id === postFilter); return p ? `${p.role} on ${p.channel}` : 'this post'; })() : '';
  const dueCount = data?.followUps?.length || 0;

  return (
    <div className="space-y-5">
      <JourneyBar kind="hire" current="candidates" />
      <PageHeader title="Candidates" icon={UsersRound} actions={<Button onClick={() => setAdding(true)}><Plus size={15} />Add candidate</Button>}>
        Candidates from every source in one pipeline.{data ? ` ${dueCount} follow-up${dueCount === 1 ? '' : 's'} due · ${data.callsToday} call${data.callsToday === 1 ? '' : 's'} logged today.` : ''}
      </PageHeader>
      <Tabs tabs={[{ key: 'pipeline', label: 'Pipeline' }, { key: 'all', label: 'All candidates', count: candidates.length }, { key: 'followups', label: 'Follow-ups', count: dueCount, alert: dueCount > 0 }, { key: 'calls', label: 'Call log' }]} value={tab} onChange={setTab} />
      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
      {!data && <Loading>Loading candidates...</Loading>}
      {data && tab === 'pipeline' && <Pipeline candidates={candidates} today={data.today} busy={busy} onMove={move} onCall={setCalling} scores={scores} />}
      {data && tab === 'all' && <AllCandidates key={`${requestFilter}-${postFilter}`} candidates={filtered} today={data.today} filterBy={filterName} onClearFilter={() => navigate('?tab=all', { replace: true })} scores={scores} />}
      {data && tab === 'followups' && <FollowUps followUps={data.followUps} today={data.today} onCall={setCalling} />}
      {data && tab === 'calls' && <CallLog calls={data.calls} total={data.callsTotal} callsToday={data.callsToday} />}

      {adding && meta && <CandidateForm meta={meta} prefill={prefill} onClose={() => setAdding(false)} onOpen={(id) => navigate(detailPath(id))}
        onSaved={(body) => { setAdding(false); setNotice({ tone: 'good', text: `${body.candidate.name} added with a follow-up for ${formatDay(body.candidate.nextFollowUp) || 'tomorrow'}.` }); reload(); }} />}
      {calling && <CallForm candidate={calling} meta={meta} onClose={() => setCalling(null)}
        onSaved={(body) => { setCalling(null); setNotice({ tone: 'good', text: `Call logged.${body.stageChanged ? ` ${body.candidate.name} is now ${body.candidate.stage}.` : ''}` }); reload(); }} />}
    </div>
  );
}
