import { Suspense, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { LogOut, Menu } from 'lucide-react';
import Sidebar from '../../components/Sidebar.jsx';
import PendingWork from '../../components/PendingWork.jsx';
import DoctorActions from '../../components/DoctorActions.jsx';
import RolePendingSections from '../../components/RolePendingSections.jsx';
import MobileTabBar from '../../components/MobileTabBar.jsx';
import ReminderBell from '../../components/ReminderBell.jsx';
import FormulationAlarm from '../../components/medicine/FormulationAlarm.jsx';
import AdviceAlarm from '../../components/advice/AdviceAlarm.jsx';
import TransitAlarm from '../../components/medicine/TransitAlarm.jsx';
import { ChatAlarmSiren } from '../../components/teamChat/ChatAlarm.jsx';
import PaperAlarm from '../../components/medicine/PaperAlarm.jsx';
import CareCallReminders from '../../components/care/CareCallReminders.jsx';
import PageBack from '../../components/PageBack.jsx';
import VoiceTyping from '../../components/VoiceTyping.jsx';
import { TeamPendingButton } from '../../components/TeamPending.jsx';
import BrandLogo from '../../components/BrandLogo.jsx';
// Start day / End day (the HR system's; hidden for the Super Admin and when HR is switched off).
import DayClock from '../../hr/components/DayClock.jsx';
import BreakLock from '../../hr/components/BreakLock.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { prefetchGet } from '../../api/axios.js';
import { markNavigation } from '../../api/scheduler.js';
import { ROLES, getDefaultRoute, isAdminLike, myWorkPage } from '../../constants/roles.js';
import { MARKETING_HOME } from '../../systems/registry.js';

const todayRange = () => {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setHours(23, 59, 59, 999);
  return { from: start.toISOString(), to: end.toISOString() };
};

const localDate = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const localMonth = () => localDate().slice(0, 7);

const getPrefetchPlan = (role) => {
  const range = todayRange();
  const plan = [];
  if ([ROLES.ADMIN, ROLES.MANAGER, ROLES.POST_COUNSELOR, ROLES.ASSISTANT_DOCTOR, ROLES.DOCTOR, ROLES.RECEPTIONIST].includes(role)) {
    plan.push({ url: '/patients', params: { page: 1, limit: 10 } });
  }
  if ([ROLES.ADMIN, ROLES.MANAGER, ROLES.ASSISTANT_DOCTOR, ROLES.DOCTOR].includes(role)) {
    plan.push({ url: '/schedule/followups', params: range });
  }
  if ([ROLES.ADMIN, ROLES.MANAGER, ROLES.ASSISTANT_DOCTOR, ROLES.DOCTOR].includes(role)) {
    plan.push({ url: '/schedule/family-sessions', params: range });
  }

  if ([ROLES.ADMIN, ROLES.DOCTOR].includes(role)) {
    plan.push({ url: '/patients/dashboard-stats', params: { followUpDate: localDate() } });
  }
  if ([ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT].includes(role)) {
    plan.push({ url: '/patients/pending-approvals' });
    plan.push({ url: '/patients/payments-ledger', params: { filter: 'all', dateType: 'paid', page: 1, limit: 10 } });
    if (role !== ROLES.IN_TRANSIT) plan.push({ url: '/accounts/overview', params: { filter: 'month', month: localMonth() } });
  }
  if (role === ROLES.ADMIN) plan.push({ url: '/users' });
  if ([ROLES.ADMIN, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT].includes(role)) {
    plan.push({ url: '/medicine/requests', params: { status: 'requested,in_process,made,cancelled' } });
  }
  if ([ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT].includes(role)) {
    plan.push({ url: '/courier/requests', params: { status: 'pending,dispatched,cancelled' } });
  }
  return plan;
};

const BackgroundPrefetch = ({ role }) => {
  useEffect(() => {
    const plan = getPrefetchPlan(role);
    let stopped = false;
    let index = 0;
    let timer;

    const runNext = () => {
      if (stopped || index >= plan.length) return;
      if (document.visibilityState === 'hidden' || navigator.connection?.saveData) {
        timer = window.setTimeout(runNext, 5000);
        return;
      }
      const task = plan[index++];
      prefetchGet(task.url, { params: task.params }).finally(() => {
        if (!stopped) timer = window.setTimeout(runNext, 1500);
      });
    };

    const start = () => { timer = window.setTimeout(runNext, 3000); };
    if (window.requestIdleCallback) {
      const idleId = window.requestIdleCallback(start, { timeout: 2500 });
      return () => {
        stopped = true;
        window.cancelIdleCallback(idleId);
        window.clearTimeout(timer);
      };
    }
    timer = window.setTimeout(start, 900);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [role]);

  return null;
};

const AdminLayout = () => {
  const { user, logout } = useAuth();
  const location = useLocation();
  useEffect(() => { markNavigation(); }, [location.pathname]);
  // The role's home page (dashboard, or the page it lands on) starts with its pending work.
  const onHome = user?.role && location.pathname.replace(/\/$/, '') === getDefaultRoute(user.role) && location.pathname.replace(/\/$/, '') !== myWorkPage(user.role);
  const onMarketing = user?.isSuperAdmin && (location.pathname === MARKETING_HOME || location.pathname.startsWith(MARKETING_HOME + '/'));
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  return (
    <div className="min-h-screen bg-cream flex">
      <BackgroundPrefetch role={user?.role} />
      <Sidebar />

      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 bg-charcoal/45 md:hidden" onClick={(event) => { if (event.target === event.currentTarget) setMobileNavOpen(false); }}>
          <Sidebar mobile onClose={() => setMobileNavOpen(false)} />
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile top bar */}
        <div className="md:hidden flex min-h-14 items-center justify-between gap-2 px-3 py-2 bg-teal-950 text-offwhite-100">
          <button onClick={() => setMobileNavOpen(true)} aria-label="Open navigation" className="shrink-0 -ml-1 p-2 text-teal-100/80 hover:text-offwhite-100">
            <Menu size={20} />
          </button>
          <span className="flex min-w-0 flex-1 items-center justify-center gap-2">
            <BrandLogo size="sm" className="!h-7 !w-7" />
            <span className="font-display text-[11px] font-bold leading-4">Manovaidya<span className="block font-medium">Operation System</span></span>
          </span>
          {!onMarketing && isAdminLike(user) && <TeamPendingButton dark />}
          {!onMarketing && <ReminderBell dark />}
          <button onClick={logout} aria-label="Log out" className="shrink-0 -mr-1 p-2 text-teal-100/80 hover:text-offwhite-100">
            <LogOut size={18} />
          </button>
        </div>

        {/* Desktop: the reminder bell in its own strip above the page, so it never covers a page's own buttons. */}
        {/* The doctor's alarm for formulations pending over a day (rings on every login / refresh until sent). */}
        {user?.role === ROLES.DOCTOR && <FormulationAlarm user={user} />}
        {/* The doctor's alarm, rung by a PCC while a patient query waits for the doctor's answer. */}
        {user?.role === ROLES.DOCTOR && <AdviceAlarm user={user} />}
        {/* The Manager's alarm, rung by the Medicine Department while a kit waits on the quality check (step 8). */}
        {user?.role === ROLES.MANAGER && <TransitAlarm user={user} />}
        {/* The PCC who makes treatment papers: the Medicine Department rings it while a kit waits (step 9). */}
        {user?.role === ROLES.ASSISTANT_DOCTOR && <>{/* <PaperAlarm user={user} /> */}<PaperAlarm user={user} kind="final" /></>}
        {/* Care Schedule: the call time reminder (from 10 min before the call) and own reminders of the PCC's sessions. */}
        {user?.role === ROLES.ASSISTANT_DOCTOR && <CareCallReminders />}
        {/* Team Chat alarm: a member rang this person for something important. */}
        {!onMarketing && <>
          {user && <ChatAlarmSiren user={user} />}
          <div className="hidden md:flex justify-end gap-2 px-8 pt-3 -mb-5"><DayClock />{isAdminLike(user) && <TeamPendingButton />}<ReminderBell /></div>
          {/* Phone: the day button under the top bar. */}
          <div className="flex justify-center px-3 pt-2 md:hidden"><DayClock /></div>
        </>}
        {/* Lunch or tea break: the whole screen stays locked until the person ends the break. */}
        <BreakLock />
        <main className={onMarketing ? 'app-content min-w-0 w-full flex-1 overflow-hidden p-0' : 'app-content min-w-0 w-full flex-1 p-3 pb-28 sm:p-8 sm:pb-28 md:pb-8'} style={onMarketing ? { zoom: 1 } : undefined}>
          {onHome && <PendingWork />}
          {/* Control Room (home of the Admin, Manager and Doctor), below "Your pending work": everything waiting on the
              doctor in maroon, then one coloured section per role that has work pending. */}
          {onHome && [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR].includes(user?.role) && <><DoctorActions /><RolePendingSections /></>}
          {/* Back to the page you came from (every page except home and the ones with their own Back). */}
          {!onMarketing && <PageBack />}
          {/* Voice typing (mic) on whichever note / text box is in use, on every page. */}
          {!onMarketing && <VoiceTyping />}
          <Suspense fallback={<div className="py-4 text-sm text-charcoal/60" role="status">Loading page...</div>}>
            <Outlet />
          </Suspense>
        </main>
        {!onMarketing && <MobileTabBar onMenu={() => setMobileNavOpen(true)} />}
      </div>
    </div>
  );
};

export default AdminLayout;
