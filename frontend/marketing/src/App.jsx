import { lazy, Suspense, useEffect, useLayoutEffect, useRef } from 'react'
import Layout from './components/Layout.jsx'
import { go, Loading, parseHash, Toaster, useApi, useRoute } from './components/ui.jsx'
import { AuthProvider, useAuth } from './context/AuthContext.jsx'
import { embedded as EMBEDDED } from './api/client.js'
import Activity from './pages/Activity.jsx'
const AdEngine = lazy(() => import('./pages/AdEngine.jsx'))
import Approvals from './pages/Approvals.jsx'
import ContentPlan from './pages/ContentPlan.jsx'
import ContentProduction from './pages/ContentProduction.jsx'
const Strategy = lazy(() => import('./pages/Strategy.jsx'))
const Publishing = lazy(() => import('./pages/Publishing.jsx'))
const Outreach = lazy(() => import('./pages/Outreach.jsx'))
const SeoAutopilot = lazy(() => import('./pages/SeoAutopilot.jsx'))
import Login from './pages/Login.jsx'
import MyDay from './pages/MyDay.jsx'
import MyDesk from './pages/MyDesk.jsx'
import OrganicGrowth from './pages/OrganicGrowth.jsx'
import OwnerDashboard from './pages/OwnerDashboard.jsx'
import Performance from './pages/Performance.jsx'
import Partners from './pages/Partners.jsx'
import PlatformsHub from './pages/PlatformsHub.jsx'
import Playbook from './pages/Playbook.jsx'
import Reports from './pages/Reports.jsx'
import Insights from './pages/Insights.jsx'
import RolesAccess from './pages/RolesAccess.jsx'
import Scorecards from './pages/Scorecards.jsx'
import SeoCommand from './pages/SeoCommand.jsx'
import Settings from './pages/Settings.jsx'
const Operating = lazy(() => import('./pages/Operating.jsx'))
import Tracking from './pages/Tracking.jsx'
import { LeadEngine, Budget, SalesBridge } from './pages/LeadPlanning.jsx'
const PaidAds = lazy(() => import('./pages/PaidAds.jsx'))
const Journey = lazy(() => import('./pages/Journey.jsx'))
const Sprint = lazy(() => import('./pages/AdEngine.jsx').then(module => ({default:module.Sprint})))
import Trust from './pages/Trust.jsx'
import Verification from './pages/Verification.jsx'
import WritersDesk from './pages/WritersDesk.jsx'
import './App.css'

if (EMBEDDED) document.documentElement.classList.add('embedded-marketing')

// Page key -> [title, component]. Keys match the server's access matrix (backend/config/roles.js).
const PAGES = {
  owner: ['Owner Dashboard', OwnerDashboard],
  rdesk: ['My Desk', MyDesk],
  home: ['My Dashboard', () => <MyDay dashboard />],
  myday: ['My Day', MyDay],
  perfos: ['Performance OS', Performance],
  score: ['Scorecards', Scorecards],
  insights: ['Insights & Outcomes', Insights],
  reports: ['Reports', Reports],
  track: ['Tracking & Lead Quality', Tracking],
  engine: ['Lead Engine', LeadEngine],
  ads: ['Paid Ads Hub', PaidAds],
  aplan: ['Ad Creative Sprint', Sprint],
  budget: ['Budget & ROI', Budget],
  bridge: ['Sales Bridge', SalesBridge],
  smx: ['Lead Journey & ROI', Journey],
  adeng: ['Ad Engine', AdEngine],
  wdesk: ["Writer's Desk", WritersDesk],
  content: ['Content Studio', Publishing],
  cauto: ['Content Autopilot', Publishing],
  cstrat: ['Content Strategy & Targets', Publishing],
  social: ['Social Growth', Outreach],
  seoap: ['SEO Autopilot', SeoAutopilot],
  orm: ['Reputation (ORM)', Outreach],
  pr: ['PR Management', Outreach],
  growth: ['Growth Loops', Outreach],
  cplan: ['Content Plan (next month)', ContentPlan],
  cprod: ['Content Production', ContentProduction],
  pplay: ['Platform Playbook', Playbook],
  platforms: ['Platforms Hub', PlatformsHub],
  orgeng: ['Organic Growth Engine', OrganicGrowth],
  seo: ['SEO Command', SeoCommand],
  strategy: ['Strategy & Audiences', Strategy],
  intel: ['Competitors & Market', Strategy],
  lab: ['Ideas & Experiments', Strategy],
  trust: ['Trust & Testimonials', Trust],
  partners: ['Partnerships & Seminars', Partners],
  approve: ['Approvals & Compliance', Approvals],
  verify: ['Task Verification', Verification],
  team: ['Team & KPIs', Operating],
  training: ['Training & Feedback', Operating],
  sops: ['SOPs & Checklists', Operating],
  assets: ['Assets, Tools & Learning', Operating],
  tech: ['IT & Development', Operating],
  connect: ['Integrations & Agents', Operating],
  scale: ['Scale & Branches', Operating],
  activity: ['Activity Log', Activity],
  access: ['Roles & Access', RolesAccess],
  settings: ['Settings & Data', Settings],
}

function Shell() {
  const { user } = useAuth()
  return <RoleShell key={user?.role} />
}

function RoleShell() {
  const { session, loading, can, logout } = useAuth()
  const { page } = useRoute()
  const embedded = EMBEDDED
  const queue = useApi(can('approve') ? '/work/approvals' : null)
  const pending = ['content','studio','ads','proposals','rules','articles','consent'].reduce((n,k)=>n+(queue.data?.[k]?.length||0),0)
  const refreshQueue=queue.reload
  useEffect(()=>{
    window.addEventListener('mv:review-changed',refreshQueue)
    return ()=>window.removeEventListener('mv:review-changed',refreshQueue)
  },[refreshQueue])
  const currentState = useRef({ session, page })
  useLayoutEffect(() => { currentState.current = { session, page } }, [session, page])
  useEffect(() => {
    if (!embedded || window.parent === window) return
    const parentOrigin = document.referrer ? new URL(document.referrer).origin : null
    if (!parentOrigin) return
    const receive = (event) => {
      if (event.source !== window.parent || event.origin !== parentOrigin) return
      if (event.data?.type === 'marketing:go' && PAGES[event.data.page] && parseHash().page !== event.data.page) go(event.data.page)
      if (event.data?.type === 'marketing:logout') logout()
      if (event.data?.type === 'marketing:request-state') {
        const current = currentState.current
        window.parent.postMessage({ type: 'marketing:state', nav: current.session?.nav || [], page: current.session ? current.page : '' }, parentOrigin)
      }
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [embedded, logout])
  // Report the current page to whichever frame embeds this app (embedded or not), so the parent
  // URL can follow in-app navigation. Standalone use (no parent frame) sends nothing.
  useEffect(() => {
    if (window.parent === window) return
    const parentOrigin = document.referrer ? new URL(document.referrer).origin : '*'
    window.parent.postMessage({ type: 'marketing:state', nav: session?.nav || [], page: session ? page : '', pending }, parentOrigin)
  }, [session, page, pending])
  const allowed = session && PAGES[page] && can(page, 'v')
  useEffect(() => {
    if (session?.landing && !allowed) go(session.landing)
  }, [session, allowed])
  if (loading) return <Loading />
  if (embedded && !session) return <p role="alert" className="empty">Marketing could not load your session. <button className="btn" onClick={() => window.location.reload()}>Retry</button></p>
  if (!session) return <Login />
  if (!session.landing) return (
    <Layout page="" title="Marketing CRM" embedded={embedded}>
      <p className="empty">Your role has no Marketing pages assigned. Ask the Marketing Owner to update your access.</p>
      {!embedded && <button className="btn" onClick={logout}>Sign out</button>}
    </Layout>
  )
  if (!allowed) return <Loading />
  const [title, Page] = PAGES[page]
  return (
    <Layout page={page} title={title} embedded={embedded} pending={pending}>
      <Suspense fallback={<Loading />}><Page key={`${session.user.role}:${page}`} /></Suspense>
    </Layout>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <Shell />
      <Toaster />
    </AuthProvider>
  )
}
