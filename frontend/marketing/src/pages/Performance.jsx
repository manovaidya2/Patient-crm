import { lazy, Suspense } from 'react'
import { Loading } from '../components/ui.jsx'

const Workspace = lazy(() => import('./PerformanceWorkspace.jsx'))

export default function Performance() {
  return (
    <Suspense fallback={<Loading />}>
      <Workspace />
    </Suspense>
  )
}
