import { useEffect, useState } from 'react';
import { BadgeCheck, Check, Paperclip, X } from 'lucide-react';
import api from '../../../api/axios.js';
import Button from '../../../components/ui/Button.jsx';
import Badge from '../../../components/ui/Badge.jsx';
import Modal from '../../../components/ui/Modal.jsx';
import { errorText } from '../../useHr.js';
import { DataTable, Empty, Field, Loading, Notice, PageHeader, Panel, Tabs, inputClass } from '../../components/HrUi.jsx';
import { useLoad, useTab, when } from './opsUi.jsx';

const HOW = [
  ['System-verified tasks', 'Tasks the system can see (candidate calls logged, follow-ups cleared, attendance marked, floor rounds, surprise checks, end-of-day report) tick themselves. Nobody can tick them by hand.', 'Working now'],
  ['Proof with every tick', 'Each task asks for proof: a number, a link, a short note, a keyword list or a photo. Empty or vague proof is refused.', 'Working now'],
  ['Random spot checks', 'A share of ticks go to the HR Admin to verify against the real output. Failed checks untick the task and lower the score.', 'Working now'],
  ['Burst detection', 'Five or more ticks within 3 minutes are flagged; that pattern usually means ticking at the end of the day without doing the work.', 'Working now'],
  ['Time stamps and audit', 'Every tick and change has the server time and the person in the Activity Log.', 'Working now'],
  ['Source data checks', 'Calls from recordings and posts from job sites: the system reads the work itself.', 'Needs integrations'],
  ['Integrity rule', 'False reporting is a critical breach in the code of conduct and in the TRP and interview criteria.', 'Policy in place'],
];
const trustTone = (t) => (t === null ? 'default' : t >= 95 ? 'green' : t >= 80 ? 'amber' : 'danger');
const openFile = async (id) => {
  try { const { data } = await api.get(`/hr/ops/my-day/ticks/${id}/file`, { responseType: 'blob', skipCache: true }); window.open(URL.createObjectURL(data), '_blank', 'noopener'); } catch { /* nothing more to show */ }
};

function SettingsCard({ config, onSaved }) {
  const [form, setForm] = useState(config);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  useEffect(() => { setForm(config); }, [config]);
  const save = async (event) => {
    event.preventDefault(); setBusy(true); setError(''); setSaved('');
    try { const { data } = await api.put('/hr/ops/config', { verifyPct: form.verifyPct, callTarget: form.callTarget }); onSaved(data.config); setSaved('Saved.'); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  return (
    <Panel title="Settings" hint="The proof each task asks for is set in My Day > Recurring tasks.">
      <form onSubmit={save} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Share of ticks spot-checked (%)"><input className={inputClass} type="number" min={0} max={100} value={form.verifyPct} onChange={(event) => setForm({ ...form, verifyPct: event.target.value })} /></Field>
          <Field label="Candidate calls a day (HR)" hint="The daily call target of the hiring call task."><input className={inputClass} type="number" min={1} max={500} value={form.callTarget} onChange={(event) => setForm({ ...form, callTarget: event.target.value })} /></Field>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        {saved && <Notice tone="good">{saved}</Notice>}
        <div className="flex justify-end"><Button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save'}</Button></div>
      </form>
    </Panel>
  );
}

// Task Verification (Admin panel): ticked tasks picked for a spot check, trust per person, how cheating is prevented.
export default function TaskVerification() {
  const [tab, setTab] = useTab('checks');
  const { data, error, reload, setData } = useLoad('/hr/ops/verify');
  const [failing, setFailing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  if (error && !data) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Loading>Loading spot checks...</Loading>;

  const decide = async (id, verdict, note = '') => {
    setBusy(true); setActionError('');
    try { await api.post(`/hr/ops/verify/${id}`, { verdict, note }); setNotice(verdict === 'pass' ? 'Passed.' : 'Recorded. The task is unticked.'); setFailing(null); await reload(); } catch (err) { setActionError(errorText(err)); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Task Verification" icon={BadgeCheck} eyebrow="Admin panel">
        Every ticked task carries proof. A random {data.config.verifyPct}% of ticks, and every burst of quick ticks, come here to be checked against the real work. A failed check unticks the task, lowers the person's score and is recorded.
      </PageHeader>
      {notice && <Notice tone="good">{notice}</Notice>}
      {actionError && !failing && <Notice tone="error">{actionError}</Notice>}
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'checks', label: 'Spot checks', count: data.pending.length, alert: data.pending.length > 0 }, { key: 'trust', label: 'Trust by person' }, { key: 'how', label: 'How it works' }]} />

      {tab === 'checks' && (
        data.pending.length ? (
          <ul className="space-y-3">
            {data.pending.map((p) => (
              <li key={p.id} className="rounded-[14px] border border-[#E8DFCB] bg-white p-4 shadow-card">
                <p className="text-[14px] font-semibold text-charcoal">{p.taskText}</p>
                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-charcoal/60">{p.userName} · {when(p.at)} · {p.why}<Badge tone="default">{p.proofName}</Badge></p>
                <p className="mt-2 break-words rounded-lg bg-offwhite-100 px-3 py-2 text-[13px] text-charcoal">
                  <span className="font-semibold">Proof: </span>
                  {p.proofType === 'none' ? 'No proof required for this task: confirm with the person or the output.' : /^https?:\/\//i.test(p.proof) ? <a href={p.proof} target="_blank" rel="noreferrer noopener" className="text-sage underline">{p.proof}</a> : p.proof || '—'}
                  {p.hasFile && <button type="button" onClick={() => openFile(p.id)} className="ml-2 inline-flex items-center gap-1 font-semibold text-sage hover:text-charcoal"><Paperclip size={12} />{p.fileName || 'Open file'}</button>}
                </p>
                <div className="mt-3 flex flex-wrap justify-end gap-2">
                  {p.own ? <span className="text-xs text-charcoal/55">Your own task: someone else checks it.</span> : <>
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => { setActionError(''); setFailing({ id: p.id, task: p.taskText, note: '' }); }}><X size={13} />Failed</Button>
                    <Button size="sm" disabled={busy} onClick={() => decide(p.id, 'pass')}><Check size={13} />Passed</Button>
                  </>}
                </div>
              </li>
            ))}
          </ul>
        ) : <Empty>Nothing waiting. Spot checks appear here as people tick tasks.</Empty>
      )}

      {tab === 'trust' && (
        <Panel title="Trust by person, last 30 days" hint='Trust = checks passed out of checks done. It feeds the "Spot-checked tasks that passed" KPI in the HR Scorecard.'>
          <DataTable rows={data.trust} empty="No ticks in the last 30 days." columns={[
            { key: 'name', label: 'Person', render: (r) => <><span className="font-semibold">{r.name}</span><span className="block text-xs text-charcoal/55">{r.level === 'admin' ? 'HR Admin' : 'HR'}</span></> },
            { key: 'ticks', label: 'Ticks', align: 'right' },
            { key: 'system', label: 'System-verified', align: 'right' },
            { key: 'passed', label: 'Passed', align: 'right' },
            { key: 'failed', label: 'Failed', align: 'right' },
            { key: 'waiting', label: 'Waiting', align: 'right' },
            { key: 'bursts', label: 'Burst flags', align: 'right' },
            { key: 'trust', label: 'Trust', align: 'right', render: (r) => <Badge tone={trustTone(r.trust)}>{r.trust === null ? '—' : `${r.trust}%`}</Badge> },
          ]} />
        </Panel>
      )}

      {tab === 'how' && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Panel title="How false ticking is prevented">
            <ol className="space-y-3">
              {HOW.map(([title, text, status], index) => (
                <li key={title} className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-teal-950 font-display text-xs font-bold text-offwhite-100">{index + 1}</span>
                  <span className="min-w-0 text-[13px]">
                    <span className="flex flex-wrap items-center gap-2 font-semibold text-charcoal">{title}<Badge tone={status === 'Working now' ? 'green' : status === 'Policy in place' ? 'teal' : 'amber'}>{status}</Badge></span>
                    <span className="mt-0.5 block leading-relaxed text-charcoal/70">{text}</span>
                  </span>
                </li>
              ))}
            </ol>
          </Panel>
          <SettingsCard config={data.config} onSaved={(config) => setData({ ...data, config })} />
        </div>
      )}

      <Modal open={Boolean(failing)} onClose={() => !busy && setFailing(null)} title="Failed check">
        {failing && (
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); decide(failing.id, 'fail', failing.note); }}>
            <p className="text-sm text-charcoal">{failing.task}</p>
            <Field label="What did not match?" required><textarea className={`${inputClass} min-h-[80px]`} required minLength={5} maxLength={500} value={failing.note} onChange={(event) => setFailing({ ...failing, note: event.target.value })} autoFocus /></Field>
            {actionError && <Notice tone="error">{actionError}</Notice>}
            <div className="flex justify-end gap-2 border-t border-cardline pt-4"><Button variant="outline" onClick={() => setFailing(null)} disabled={busy}>Cancel</Button><Button variant="danger" type="submit" disabled={busy}>{busy ? 'Saving...' : 'Record failed check'}</Button></div>
          </form>
        )}
      </Modal>
    </div>
  );
}
