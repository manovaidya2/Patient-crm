import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Copy, ExternalLink, Megaphone, Pencil, Plus, UserPlus, Users } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import { formatDay, formatMoney } from '../../constants.js';
import { HR_PAGES } from '../../nav.js';
import JourneyBar from '../../components/JourneyBar.jsx';
import { DataTable, Loading, Notice, PageHeader, Panel, Tabs } from '../../components/HrUi.jsx';
import { AdForm, PostForm, PostPill, copyText, useIntakeMeta, useLoad } from './intakeUi.jsx';

const money = (value) => (value == null ? '—' : formatMoney(value));
const Mini = ({ label, value }) => <span className="text-xs text-charcoal/60">{label} <b className="font-bold text-charcoal">{value}</b></span>;

function PostsTab({ data, meta, reload, setNotice }) {
  const [params] = useSearchParams();
  const [form, setForm] = useState(params.get('new') === '1' ? { prefill: { request: params.get('request') || '' } } : null);
  const [jdText, setJdText] = useState(null);
  const live = data.posts.filter((p) => p.status !== 'Closed');
  // "Post text": the JD of this role (or of its request's family) as a job post.
  const postText = async (post) => {
    try {
      const { data: body } = await api.get('/hr/intake/jds', { skipCache: true });
      const jds = body.jds.filter((j) => !j.archived);
      const request = meta?.requests?.find((r) => r.id === post.request);
      const jd = jds.find((j) => j.title.toLowerCase() === post.role.toLowerCase()) || jds.find((j) => request && j.roleFamily === request.roleFamily);
      if (!jd) { setNotice({ tone: 'warn', text: `No job description matches ${post.role}. Add one in Manpower & JDs.` }); return; }
      const text = jd.postText.replace(/^We are hiring: .*/, `We are hiring: ${post.role}`);
      if (await copyText(text)) setNotice({ tone: 'good', text: `Job post text for ${post.role} copied.` }); else setJdText(text);
    } catch { setNotice({ tone: 'error', text: 'The job description could not be loaded.' }); }
  };
  const columns = [
    { key: 'role', label: 'Role', render: (p) => <span className="font-semibold">{p.role}</span> },
    { key: 'channel', label: 'Channel' },
    { key: 'postedOn', label: 'Posted on', render: (p) => formatDay(p.postedOn) },
    { key: 'cost', label: 'Cost', align: 'right', render: (p) => money(p.cost) },
    { key: 'applicants', label: 'Applicants', align: 'right', render: (p) => `${p.applicants}${p.linked.applicants ? ` (${p.linked.applicants} in CRM)` : ''}` },
    { key: 'shortlisted', label: 'Shortlisted', align: 'right' },
    { key: 'hired', label: 'Hired', align: 'right', render: (p) => Math.max(p.hired, p.linked.joined) },
    { key: 'status', label: 'Status', render: (p) => <PostPill status={p.status} /> },
    { key: 'link', label: 'Link', render: (p) => (p.link ? <a href={p.link} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 font-semibold text-sage">Open<ExternalLink size={12} /></a> : '') },
  ];
  return (
    <div className="space-y-5">
      <Notice>Post each open role on several channels, record the cost, and see which channel brings candidates who actually join.</Notice>
      {live.length > 0 && (
        <Panel title="Live posts and their applicants" hint="Applicants are linked to the post they came from.">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {live.map((p) => (
              <article key={p.id} className="flex flex-col gap-2.5 rounded-xl border border-[#F0E8D8] bg-offwhite-100/50 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0"><p className="font-bold text-charcoal">{p.role}</p>
                    <p className="text-xs text-charcoal/60">{p.channel} · posted {formatDay(p.postedOn) || '—'}{p.requestStatus ? ` · request ${p.requestStatus}` : ''}</p></div>
                  <PostPill status={p.status} />
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  <Mini label="Applicants" value={p.linked.applicants} />
                  <Mini label="Interviewed" value={p.linked.interviewed} />
                  <Mini label="Joined" value={p.linked.joined} />
                  <Mini label="Cost" value={money(p.cost)} />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link to={`${HR_PAGES.candidates}?new=1&post=${p.id}`}><Button size="sm"><UserPlus size={13} />Add applicant</Button></Link>
                  {p.linked.applicants > 0 && <Link to={`${HR_PAGES.candidates}?tab=all&post=${p.id}`}><Button size="sm" variant="outline"><Users size={13} />View ({p.linked.applicants})</Button></Link>}
                  <Button size="sm" variant="ghost" onClick={() => postText(p)}><Copy size={13} />Post text</Button>
                  <Button size="sm" variant="ghost" onClick={() => setForm({ post: p })}><Pencil size={13} />Edit</Button>
                </div>
              </article>
            ))}
          </div>
        </Panel>
      )}
      <Panel title="Job posts and sourcing" action={<Button size="sm" onClick={() => setForm({ prefill: {} })}><Plus size={14} />Add job post</Button>}>
        <DataTable columns={columns} rows={data.posts} onRowClick={(p) => setForm({ post: p })} empty="No job posts yet. Post an approved request." />
      </Panel>
      {form && <PostForm post={form.post} prefill={form.prefill} meta={meta} onClose={() => setForm(null)}
        onSaved={(body) => { setForm(null); setNotice({ tone: 'good', text: form.post ? 'Job post saved.' : `Job posted.${body?.requestOpened ? ' The request is now Open.' : ''} Add applicants as they come in.` }); reload(); }} />}
      {jdText && <Panel title="Job post text" hint="Copying did not work in this browser: select the text and copy it." action={<Button size="sm" variant="ghost" onClick={() => setJdText(null)}>Close</Button>}><pre className="whitespace-pre-wrap rounded-lg bg-offwhite-100 p-3 text-[13px] leading-relaxed text-charcoal">{jdText}</pre></Panel>}
    </div>
  );
}

function ChannelsTab({ data }) {
  const columns = [
    { key: 'channel', label: 'Channel', render: (r) => <span className="font-semibold">{r.channel}</span> },
    { key: 'posts', label: 'Posts', align: 'right' },
    { key: 'cost', label: 'Cost', align: 'right', render: (r) => money(r.cost) },
    { key: 'candidates', label: 'Candidates', align: 'right' },
    { key: 'interviewed', label: 'Interviewed', align: 'right' },
    { key: 'joined', label: 'Joined', align: 'right' },
    { key: 'costPerCandidate', label: 'Cost per candidate', align: 'right', render: (r) => money(r.costPerCandidate) },
    { key: 'costPerHire', label: 'Cost per hire', align: 'right', render: (r) => money(r.costPerHire) },
  ];
  return (
    <Panel title="Which channel works" hint="Candidates come from the Candidates page (their source); costs from Job posts.">
      <DataTable columns={columns} rows={data.channels} rowKey={(r) => r.channel} empty="Add posts and candidates to see this." />
    </Panel>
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
      <PageHeader title="Job Posts & Sourcing" icon={Megaphone}>Post approved openings on job sites and social media, and see which channel brings people who join.</PageHeader>
      <Tabs tabs={TABS} value={tab} onChange={(key) => { setNotice(null); navigate(`?tab=${key}`, { replace: true }); }} />
      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {!error && !data && <Loading>Loading job posts...</Loading>}
      {data && tab === 'posts' && <PostsTab data={data} meta={meta} reload={reload} setNotice={setNotice} />}
      {data && tab === 'channels' && <ChannelsTab data={data} />}
      {data && tab === 'ads' && <AdsTab data={data} meta={meta} reload={reload} setNotice={setNotice} />}
    </div>
  );
}
