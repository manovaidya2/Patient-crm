import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Copy, Download, ExternalLink, LayoutGrid, List, Megaphone, Pause, Pencil, Play, Plus, RotateCcw, UserPlus, Users, XCircle } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import { formatDay, formatMoney } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import JourneyBar from '../../components/JourneyBar.jsx';
import { DataTable, Empty, Loading, Notice, PageHeader, Panel, Tabs } from '../../components/HrUi.jsx';
import ChannelPerformance from './ChannelPerformance.jsx';
import DeleteRecord from '../../components/DeleteRecord.jsx';
import { AdForm, PostForm, PostPill, copyText, downloadJdPdf, jdForPost, jdHasText, useIntakeMeta, useLoad } from './intakeUi.jsx';

const money = (value) => (value == null ? '—' : formatMoney(value));
const Mini = ({ label, value }) => <span className="text-xs text-charcoal/60">{label} <b className="font-bold tabular-nums text-charcoal">{value}</b></span>;
// The states a post can be in, in the order of the filter. "Open" is every post that is not closed.
const FILTERS = [
  { key: 'open', label: 'Open', match: (p) => p.status !== 'Closed', empty: 'No job is posted right now. Post an approved request with "Post a job".' },
  { key: 'Live', label: 'Live', match: (p) => p.status === 'Live', empty: 'No post is live.' },
  { key: 'Paused', label: 'Paused', match: (p) => p.status === 'Paused', empty: 'No post is paused.' },
  { key: 'Draft', label: 'Draft', match: (p) => p.status === 'Draft', empty: 'No draft post.' },
  { key: 'Closed', label: 'Closed', match: (p) => p.status === 'Closed', empty: 'No post is closed yet. A closed post keeps its applicants and its numbers, and can be reopened.' },
  { key: 'all', label: 'All', match: () => true, empty: 'No job posts yet. Post an approved request with "Post a job".' },
];
// What can be done to a post from each state: [new status, label, icon, what the notice says].
const MOVES = {
  Live: [['Paused', 'Pause', Pause, 'paused'], ['Closed', 'Close', XCircle, 'closed']],
  Paused: [['Live', 'Resume', Play, 'live again'], ['Closed', 'Close', XCircle, 'closed']],
  Draft: [['Live', 'Make live', Play, 'live'], ['Closed', 'Close', XCircle, 'closed']],
  Closed: [['Live', 'Reopen', RotateCcw, 'reopened and live']],
};
const STRIPE = { Live: 'bg-[#2F7D55]', Paused: 'bg-[#D9A441]', Draft: 'bg-[#A9B5A3]', Closed: 'bg-charcoal/25' };
function Stat({ label, value, sub, tone = '' }) {
  return (
    <div className="rounded-xl border border-[#E8DFCB] bg-white px-3.5 py-3">
      <p className="text-[11px] font-bold uppercase tracking-wide text-charcoal/45">{label}</p>
      <p className={`mt-1 font-display text-[20px] font-bold tabular-nums ${tone || 'text-charcoal'}`}>{value}</p>
      {sub && <p className="text-xs text-charcoal/55">{sub}</p>}
    </div>
  );
}

function PostsTab({ data, meta, reload, setNotice }) {
  const [params] = useSearchParams();
  const [form, setForm] = useState(params.get('new') === '1' ? { prefill: { request: params.get('request') || '' } } : null);
  const [jdText, setJdText] = useState(null);
  const [filter, setFilter] = useState('open');
  const [view, setView] = useState('cards');
  const [busy, setBusy] = useState('');
  const active = FILTERS.find((f) => f.key === filter);
  const shown = useMemo(() => data.posts.filter(active.match), [data.posts, active]);
  // One job (a request, or a role with no request) with the channels it is posted on.
  const jobs = useMemo(() => {
    const map = new Map();
    shown.forEach((p) => {
      const key = p.request || `role:${p.role.toLowerCase()}`;
      if (!map.has(key)) map.set(key, { key, role: p.requestRole || p.role, request: p.request, requestStatus: p.requestStatus, posts: [] });
      map.get(key).posts.push(p);
    });
    const rank = { Live: 0, Paused: 1, Draft: 2, Closed: 3 };
    return [...map.values()].map((job) => ({ ...job, posts: job.posts.sort((a, b) => rank[a.status] - rank[b.status] || a.channel.localeCompare(b.channel)), open: job.posts.some((p) => p.status !== 'Closed') }))
      .sort((a, b) => Number(b.open) - Number(a.open) || a.role.localeCompare(b.role));
  }, [shown]);
  const sum = (posts, pick) => posts.reduce((total, p) => total + (pick(p) || 0), 0);
  const count = (status) => data.posts.filter((p) => p.status === status).length;
  const openPosts = data.posts.filter((p) => p.status !== 'Closed');

  // Pause, resume, close or reopen one post. Nothing is deleted: a closed post keeps its applicants and numbers.
  const move = async (post, [status, , , word]) => {
    setBusy(post.id); setNotice(null);
    try {
      await api.patch(`/hr/intake/posts/${post.id}`, { status });
      setNotice({ tone: 'good', text: `${post.role} on ${post.channel} is ${word}.${status === 'Closed' ? ' It is kept under "Closed" with its applicants, and can be reopened any time.' : ''}` });
      reload();
    } catch (err) { setNotice({ tone: 'error', text: err.response?.data?.message || 'This could not be saved. Check the connection and try again.' }); } finally { setBusy(''); }
  };
  const moveButtons = (p) => (MOVES[p.status] || []).map((step) => {
    const [status, label, Icon] = step;
    return <Button key={status} size="sm" variant={p.status === 'Closed' ? 'outline' : 'ghost'} disabled={busy === p.id} onClick={(e) => { e.stopPropagation(); move(p, step); }}><Icon size={13} />{label}</Button>;
  });
  // "Post text": the JD of this role (or of its request's family) as a job post.
  const postText = async (post) => {
    try {
      const { data: body } = await api.get('/hr/intake/jds', { skipCache: true });
      const jd = jdForPost(body.jds.filter((j) => !j.archived), post, meta?.requests);
      if (!jd) { setNotice({ tone: 'warn', text: `No job description matches ${post.role}. Add one in Manpower & JDs.` }); return; }
      // A JD added as a PDF has no text to copy: its PDF is the job description.
      if (!jdHasText(jd) && jd.hasPdf) { setNotice({ tone: 'warn', text: `The job description of ${post.role} is kept as a PDF. Use "JD PDF" on this job to download it.` }); return; }
      const text = jd.postText.replace(/^We are hiring: .*/, `We are hiring: ${post.role}`);
      if (await copyText(text)) setNotice({ tone: 'good', text: `Job post text for ${post.role} copied.` }); else setJdText(text);
    } catch { setNotice({ tone: 'error', text: 'The job description could not be loaded.' }); }
  };
  // The PDF of the JD this job is posted from (the one "Copy post text" uses), when one was uploaded.
  const pdfJd = (post) => { const jd = jdForPost(meta?.jds, post, meta?.requests); return jd?.hasPdf ? jd : null; };
  const jdPdf = async (jd) => {
    try { await downloadJdPdf(jd); } catch { setNotice({ tone: 'error', text: `The PDF of ${jd.title} could not be downloaded. Check the connection and try again.` }); }
  };
  const columns = [
    { key: 'role', label: 'Job', render: (p) => <span className="font-semibold">{p.role}</span> },
    { key: 'channel', label: 'Channel' },
    { key: 'status', label: 'Status', render: (p) => <PostPill status={p.status} /> },
    { key: 'postedOn', label: 'Posted on', render: (p) => formatDay(p.postedOn) },
    { key: 'cost', label: 'Cost', align: 'right', render: (p) => money(p.cost) },
    { key: 'applicants', label: 'Applicants', align: 'right', render: (p) => p.linked.applicants },
    { key: 'interviewed', label: 'Interviewed', align: 'right', render: (p) => p.linked.interviewed },
    { key: 'joined', label: 'Joined', align: 'right', render: (p) => p.linked.joined },
    { key: 'said', label: 'Channel says', render: (p) => (p.applicants || p.shortlisted || p.hired ? `${p.applicants} applied · ${p.shortlisted} shortlisted · ${p.hired} hired` : '') },
    { key: 'act', label: '', render: (p) => <span className="flex flex-wrap justify-end gap-1">{moveButtons(p)}<DeleteRecord kind="post" id={p.id} name={`${p.role} on ${p.channel}`} onDeleted={(text) => { setNotice({ tone: 'good', text }); reload(); }} /></span> },
  ];
  const rows = [...shown].sort((a, b) => (a.request || a.role).localeCompare(b.request || b.role) || a.channel.localeCompare(b.channel));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
        <Stat label="Live posts" value={count('Live')} sub={`${new Set(openPosts.map((p) => p.request || p.role.toLowerCase())).size} job(s) being hired`} tone={count('Live') ? 'text-[#1F6B41]' : ''} />
        <Stat label="Paused" value={count('Paused')} sub={count('Draft') ? `${count('Draft')} draft` : 'Not taking applicants'} />
        <Stat label="Closed" value={count('Closed')} sub="Kept with their numbers" />
        <Stat label="Applicants (open posts)" value={sum(openPosts, (p) => p.linked.applicants)} sub={`${sum(openPosts, (p) => p.linked.joined)} joined`} />
        <Stat label="Spent (open posts)" value={money(sum(openPosts, (p) => p.cost))} sub={`All posts ${money(sum(data.posts, (p) => p.cost))}`} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show posts by status">
          {FILTERS.map((f) => {
            const n = data.posts.filter(f.match).length;
            const on = filter === f.key;
            return <button key={f.key} type="button" aria-pressed={on} onClick={() => setFilter(f.key)} className={`rounded-full border px-3 py-1.5 text-[13px] font-semibold outline-none transition focus-visible:ring-2 focus-visible:ring-sage/50 ${on ? 'border-teal-800 bg-teal-800 text-white' : 'border-cardline bg-white text-charcoal/75 hover:border-sage/50'}`}>{f.label} <span className={`tabular-nums ${on ? 'text-white/80' : 'text-charcoal/45'}`}>{n}</span></button>;
          })}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <div className="inline-flex overflow-hidden rounded-lg border border-cardline" role="group" aria-label="Show as cards or as a table">
            {[['cards', 'Cards', LayoutGrid], ['table', 'Table', List]].map(([key, label, Icon]) => <button key={key} type="button" aria-pressed={view === key} title={label} aria-label={label} onClick={() => setView(key)} className={`px-2.5 py-2 outline-none transition focus-visible:ring-2 focus-visible:ring-sage/50 ${view === key ? 'bg-teal-800 text-white' : 'bg-white text-charcoal/65 hover:bg-offwhite-100'}`}><Icon size={15} aria-hidden="true" /></button>)}
          </div>
          <Button onClick={() => setForm({ prefill: {} })}><Plus size={14} />Post a job</Button>
        </div>
      </div>

      {shown.length === 0 && <Empty>{active.empty}</Empty>}

      {shown.length > 0 && view === 'cards' && (
        <div className="grid gap-4 xl:grid-cols-2">
          {jobs.map((job) => (
            <article key={job.key} className={`flex flex-col rounded-[14px] border border-[#E8DFCB] bg-white shadow-card ${job.open ? '' : 'opacity-90'}`}>
              <header className="flex flex-wrap items-start justify-between gap-2 border-b border-[#F0E8D8] px-4 py-3.5">
                <div className="min-w-0">
                  <h3 className="font-display text-[16px] font-bold text-charcoal">{job.role}</h3>
                  <p className="text-xs text-charcoal/60">{job.posts.length} {job.posts.length === 1 ? 'channel' : 'channels'}{job.requestStatus ? ` · manpower request ${job.requestStatus.toLowerCase()}` : ' · no manpower request linked'}</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button size="sm" variant="ghost" onClick={() => postText(job.posts[0])}><Copy size={13} />Copy post text</Button>
                  {pdfJd(job.posts[0]) && <Button size="sm" variant="ghost" onClick={() => jdPdf(pdfJd(job.posts[0]))}><Download size={13} />JD PDF</Button>}
                  <Button size="sm" variant="outline" onClick={() => setForm({ prefill: { request: job.request, role: job.posts[0].role }, adding: true })}><Plus size={13} />Add channel</Button>
                </div>
              </header>
              <div className="grid grid-cols-4 divide-x divide-[#F0E8D8] border-b border-[#F0E8D8] text-center">
                {[['Applicants', sum(job.posts, (p) => p.linked.applicants)], ['Interviewed', sum(job.posts, (p) => p.linked.interviewed)], ['Joined', sum(job.posts, (p) => p.linked.joined)], ['Cost', money(sum(job.posts, (p) => p.cost))]].map(([label, value]) => (
                  <div key={label} className="px-2 py-2.5"><p className="font-display text-[16px] font-bold tabular-nums text-charcoal">{value}</p><p className="text-[11px] font-semibold uppercase tracking-wide text-charcoal/45">{label}</p></div>
                ))}
              </div>
              <ul className="divide-y divide-[#F0E8D8]">
                {job.posts.map((p) => (
                  <li key={p.id} className={`relative py-3 pl-5 pr-4 ${p.status === 'Closed' ? 'bg-offwhite-100/60' : ''}`}>
                    <span className={`absolute inset-y-3 left-2 w-1 rounded-full ${STRIPE[p.status] || STRIPE.Draft}`} aria-hidden="true" />
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-charcoal">{p.channel}</span><PostPill status={p.status} />
                      <span className="text-xs text-charcoal/55">posted {formatDay(p.postedOn) || '—'}</span>
                      {p.link && <a href={p.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-sage hover:underline">Open post<ExternalLink size={11} /></a>}
                    </div>
                    <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1"><Mini label="Applicants" value={p.linked.applicants} /><Mini label="Interviewed" value={p.linked.interviewed} /><Mini label="Joined" value={p.linked.joined} /><Mini label="Cost" value={money(p.cost)} /></p>
                    {(p.applicants > 0 || p.shortlisted > 0 || p.hired > 0) && <p className="mt-0.5 text-xs text-charcoal/50">{p.channel} says: {p.applicants} applied · {p.shortlisted} shortlisted · {p.hired} hired</p>}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {p.status !== 'Closed' && <Link to={`${HR_PAGES.candidates}?new=1&post=${p.id}`}><Button size="sm" variant="outline"><UserPlus size={13} />Add applicant</Button></Link>}
                      {p.linked.applicants > 0 && <Link to={`${HR_PAGES.candidates}?tab=all&post=${p.id}`}><Button size="sm" variant="ghost"><Users size={13} />View ({p.linked.applicants})</Button></Link>}
                      <Button size="sm" variant="ghost" onClick={() => setForm({ post: p })}><Pencil size={13} />Edit</Button>
                      <DeleteRecord kind="post" id={p.id} name={`${p.role} on ${p.channel}`} onDeleted={(text) => { setNotice({ tone: 'good', text }); reload(); }} />
                      <span className="ml-auto flex flex-wrap gap-1.5">{moveButtons(p)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      )}

      {shown.length > 0 && view === 'table' && <DataTable columns={columns} rows={rows} onRowClick={(p) => setForm({ post: p })} />}

      {form && <PostForm post={form.post} prefill={form.prefill} posts={data.posts} meta={meta} onClose={() => setForm(null)}
        onSaved={(body) => { setForm(null); setNotice({ tone: 'good', text: form.post ? 'Job post saved.' : `Job posted on ${(body?.posts || []).map((p) => p.channel).join(', ') || 'the channel'}.${body?.requestOpened ? ' The request is now Open.' : ''} Add applicants as they come in.` }); reload(); }} />}
      {jdText && <Panel title="Job post text" hint="Copying did not work in this browser: select the text and copy it." action={<Button size="sm" variant="ghost" onClick={() => setJdText(null)}>Close</Button>}><pre className="whitespace-pre-wrap rounded-lg bg-offwhite-100 p-3 text-[13px] leading-relaxed text-charcoal">{jdText}</pre></Panel>}
    </div>
  );
}

function AdsTab({ data, meta, reload, setNotice }) {
  const [form, setForm] = useState(null);
  const copyAd = async () => setNotice((await copyText(meta?.adCopy || '')) ? { tone: 'good', text: 'Ad copy copied.' } : { tone: 'warn', text: 'Copying did not work in this browser. Select the text and copy it.' });
  const columns = [
    { key: 'role', label: 'Role', render: (a) => <span className="font-semibold">{a.role}</span> },
    { key: 'location', label: 'Location' },
    { key: 'dailyBudget', label: 'Daily budget', align: 'right', render: (a) => money(a.dailyBudget) },
    { key: 'start', label: 'Start', render: (a) => formatDay(a.start) },
    { key: 'applicants', label: 'Applicants', align: 'right' },
    { key: 'spend', label: 'Spend', align: 'right', render: (a) => money(a.spend) },
    { key: 'costPer', label: 'Cost per applicant', align: 'right', render: (a) => (a.applicants && a.spend ? money(Math.round(a.spend / a.applicants)) : '—') },
    { key: 'status', label: 'Status', render: (a) => <PostPill status={a.status} /> },
    { key: 'del', label: '', render: (a) => <DeleteRecord kind="ad" id={a.id} name={`Meta hiring ad: ${a.role}`} onDeleted={(text) => { setNotice({ tone: 'good', text }); reload(); }} /> },
    { key: 'notes', label: 'Message and targeting notes' },
  ];
  return (
    <div className="space-y-5">
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Hiring ads on Meta">
          <p className="text-sm text-charcoal/80">Meta ads can bring applicants for counsellor, receptionist and support roles. Create them in Meta Ads Manager and log the results here.</p>
          <dl className="mt-3 space-y-2 text-sm text-charcoal/80">
            <div><dt className="inline font-bold text-charcoal">Audience: </dt><dd className="inline">adults 20 to 40, within 15 to 20 km of the clinic, interest in healthcare, education or customer service roles.</dd></div>
            <div><dt className="inline font-bold text-charcoal">Destination: </dt><dd className="inline">click-to-WhatsApp with 3 screening questions (name, experience, current salary), or a short application form.</dd></div>
            <div><dt className="inline font-bold text-charcoal">Message: </dt><dd className="inline">role, location, hours, salary range, what you will learn; no promises about the clinic's treatment.</dd></div>
            <div><dt className="inline font-bold text-charcoal">Check: </dt><dd className="inline">Meta's rules for job and employment ads before running.</dd></div>
          </dl>
        </Panel>
        <Panel title="Ad copy starter" action={<Button size="sm" variant="outline" onClick={copyAd}><Copy size={13} />Copy</Button>}>
          <pre className="whitespace-pre-wrap rounded-lg bg-offwhite-100 p-3 text-[13px] leading-relaxed text-charcoal">{meta?.adCopy || 'Loading...'}</pre>
        </Panel>
      </div>
      <Panel title="Hiring ads (Meta)" action={<Button size="sm" onClick={() => setForm({})}><Plus size={14} />Add hiring campaign</Button>}>
        <DataTable columns={columns} rows={data.ads} onRowClick={(a) => setForm({ ad: a })} empty="No hiring campaigns logged yet." />
      </Panel>
      {form && <AdForm ad={form.ad} meta={meta} onClose={() => setForm(null)} onSaved={() => { setForm(null); setNotice({ tone: 'good', text: 'Hiring campaign saved.' }); reload(); }} />}
    </div>
  );
}

const TABS = [{ key: 'posts', label: 'Job posts' }, { key: 'channels', label: 'Channel performance' }, { key: 'ads', label: 'Hiring ads (Meta)' }];

// Job Posts & Sourcing (sample: hrpost): where each opening is posted, what it costs, and which channel brings joiners.
export default function JobPosts() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const meta = useIntakeMeta();
  const { data, error, reload } = useLoad('/hr/intake/posts');
  const [notice, setNotice] = useState(null);
  const tab = TABS.some((t) => t.key === params.get('tab')) ? params.get('tab') : 'posts';
  return (
    <div className="space-y-5">
      <JourneyBar kind="hire" current="posts" />
      <PageHeader title="Job Posts & Sourcing" icon={Megaphone}>Post each approved opening on one or several channels, pause or close a post when the job is filled, and see which channel brings people who join.</PageHeader>
      <Tabs tabs={TABS} value={tab} onChange={(key) => { setNotice(null); navigate(`?tab=${key}`, { replace: true }); }} />
      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {!error && !data && <Loading>Loading job posts...</Loading>}
      {data && tab === 'posts' && <PostsTab data={data} meta={meta} reload={reload} setNotice={setNotice} />}
      {tab === 'channels' && <ChannelPerformance />}
      {data && tab === 'ads' && <AdsTab data={data} meta={meta} reload={reload} setNotice={setNotice} />}
    </div>
  );
}
