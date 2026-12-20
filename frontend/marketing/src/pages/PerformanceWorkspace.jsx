import { useEffect, useRef } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { PageState, useApi, useRoute } from '../components/ui.jsx'
import styles from './Performance.css?inline'
import { mountPerformance } from './performanceView.js'

export default function PerformanceWorkspace() {
  const { user, can } = useAuth()
  const { params } = useRoute()
  const host = useRef(null)
  const { data, loading, error, reload } = useApi('/performance?workspace=true')
  const permissions = JSON.stringify({
    edit: can('perfos', 'e'),
    work: can('myday', 'e'),
    settings: can('settings', 'e'),
    score: can('score'),
  })
  useEffect(() => {
    if (!data || !host.current) return
    const root = host.current.shadowRoot || host.current.attachShadow({ mode: 'open' })
    return mountPerformance(root, styles, data, user._id, JSON.parse(permissions), params.tab, params.person, reload)
  }, [data, user._id, permissions, params.tab, params.person, reload])
  return (
    <PageState loading={loading} error={error}>
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600&family=Public+Sans:wght@400;500;600;700&display=swap"
      />
      <div ref={host} />
    </PageState>
  )
}
