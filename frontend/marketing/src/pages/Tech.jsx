import { api } from '../api/client.js'
import { useAuth } from '../context/AuthContext.jsx'
import { act, Bar, Card, fmtDT, PageState, Pill, Table, useApi } from '../components/ui.jsx'

export default function Tech() {
  const { can } = useAuth()
  const { data, loading, error, reload } = useApi('/admin/tech')
  return (
    <PageState loading={loading} error={error}>
      {data && (
        <>
          <Card title="Connectors" sub="Credentials live only in the server environment, never in the database. Until a connector is set up, the manual fallback is used.">
            <Table rows={data.connectors} rowKey={(r) => r.key} cols={[{ k: 'name', l: 'System' }, { k: 'c', l: 'Status', render: (r) => (r.connected ? <Pill c="good">Configured</Pill> : <Pill c="warn">Not connected</Pill>) }, { k: 'fallback', l: 'Fallback until connected' }]} />
          </Card>
          <Card title="Job health" sub="Every job logs start, end, rows and errors. Failed twice → alert to the Analyst.">
            <Table rows={data.jobs} rowKey={(r) => r.job} cols={[{ k: 'job', l: 'Job' }, { k: 'status', l: 'Last status', render: (r) => <Pill c={r.status === 'ok' ? 'good' : r.status === 'failed' ? 'bad' : 'warn'}>{r.status}</Pill> }, { k: 'lastRun', l: 'Last run', render: (r) => fmtDT(r.lastRun) }, { k: 'lastSuccess', l: 'Last success', render: (r) => fmtDT(r.lastSuccess) }, { k: 'rowsWritten', l: 'Rows', n: 1 }, { k: 'error', l: 'Error' }, { k: 'x', l: '', render: (r) => can('tech', 'e') && <button className="btn sm" onClick={async () => (await act(() => api.post(`/admin/jobs/${r.job}/run`), 'Job ran')) && reload()}>Run now</button> }]} empty="Jobs run hourly once the server is up." />
          </Card>
          <Card title="Claude usage this month" sub="Server-side calls only; every call is logged with purpose, tokens and cost.">
            <div className="row" style={{ justifyContent: 'space-between' }}><b>${data.ai.cost.toFixed(2)} of ${data.ai.capUsd} cap · {data.ai.calls} calls</b></div>
            <Bar p={data.ai.capUsd ? (data.ai.cost / data.ai.capUsd) * 100 : 0} c={data.ai.cost / (data.ai.capUsd || 1) > 0.8 ? 'bad' : 'good'} />
            <Table rows={data.ai.recent} cols={[{ k: 'at', l: 'When', render: (r) => fmtDT(r.at) }, { k: 'purpose', l: 'Purpose' }, { k: 'u', l: 'By', render: (r) => r.user?.name }, { k: 'tokens', l: 'Tokens', n: 1, render: (r) => `${r.tokensIn} / ${r.tokensOut}` }, { k: 'cost', l: 'Cost', n: 1, render: (r) => `$${(r.costUsd || 0).toFixed(3)}` }, { k: 'ok', l: '', render: (r) => (r.ok ? (r.claimBlocked ? <Pill c="warn">Claim issues</Pill> : <Pill c="good">OK</Pill>) : <Pill c="bad">{r.error}</Pill>) }]} />
          </Card>
        </>
      )}
    </PageState>
  )
}
