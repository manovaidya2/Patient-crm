import { Suspense, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { LogOut, Menu } from 'lucide-react';
import Sidebar from '../components/Sidebar.jsx';
import PendingWork from '../components/PendingWork.jsx';
import MobileTabBar from '../components/MobileTabBar.jsx';
import ReminderBell from '../components/ReminderBell.jsx';
import { ChatAlarmSiren } from '../components/teamChat/ChatAlarm.jsx';
import PageBack from '../components/PageBack.jsx';
import VoiceTyping from '../components/VoiceTyping.jsx';
import BrandLogo from '../components/BrandLogo.jsx';
// Start day / End day and the lunch / tea lock (the HR system's, for every staff login).
import DayClock from '../hr/components/DayClock.jsx';
import BreakLock from '../hr/components/BreakLock.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { markNavigation } from '../api/scheduler.js';
import { getDefaultRoute, myWorkPage } from '../constants/roles.js';
import useSalesMe from './useSales.js';
import { SystemOff } from './components/SalesUi.jsx';

// The frame of the app for a Sales login: the sidebar with the Sales menu, and the same bell, Team Chat alarm, day
// button, pending work, back link, voice typing and phone bar the Sales team had inside Operation. While the Super
// Admin has Sales switched off, the pages are replaced by one message. The Super Admin opens Sales inside the main
// layout.
export default function SalesLayout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  useEffect(() => { markNavigation(); }, [location.pathname]);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const { error } = useSalesMe();
  const off = Boolean(error?.off);
  // The first page (Appointment Management) starts with the pending work, as before.
  const path = location.pathname.replace(/\/$/, '');
  const onHome = user?.role && path === getDefaultRoute(user.role) && path !== myWorkPage(user.role);

  return (
    <div className="flex min-h-screen bg-cream">
      <Sidebar />
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 bg-charcoal/45 md:hidden" onClick={(event) => { if (event.target === event.currentTarget) setMobileNavOpen(false); }}>
          <Sidebar mobile onClose={() => setMobileNavOpen(false)} />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-h-14 items-center justify-between gap-2 bg-teal-950 px-3 py-2 text-offwhite-100 md:hidden">
          <button type="button" onClick={() => setMobileNavOpen(true)} aria-label="Open navigation" className="-ml-1 shrink-0 p-2 text-teal-100/80 hover:text-offwhite-100"><Menu size={20} /></button>
          <span className="flex min-w-0 flex-1 items-center justify-center gap-2">
            <BrandLogo size="sm" className="!h-7 !w-7" />
            <span className="font-display text-[11px] font-bold leading-4">Manovaidya<span className="block font-medium">Sales System</span></span>
          </span>
          {!off && <ReminderBell dark />}
          <button type="button" onClick={logout} aria-label="Log out" className="-mr-1 shrink-0 p-2 text-teal-100/80 hover:text-offwhite-100"><LogOut size={18} /></button>
        </div>
        {off ? (
          <main className="app-content min-w-0 w-full flex-1 p-3 sm:p-8"><SystemOff /></main>
        ) : (
          <>
            {/* Team Chat alarm: a member rang this person for something important. */}
            {user && <ChatAlarmSiren user={user} />}
            <div className="-mb-5 hidden justify-end gap-2 px-8 pt-3 md:flex"><DayClock /><ReminderBell /></div>
            {/* Phone: the day button under the top bar. */}
            <div className="flex justify-center px-3 pt-2 md:hidden"><DayClock /></div>
            {/* Lunch or tea break: the whole screen stays locked until the person ends the break. */}
            <BreakLock />
            <main className="app-content min-w-0 w-full flex-1 p-3 pb-28 sm:p-8 sm:pb-28 md:pb-8">
              {onHome && <PendingWork />}
              {/* Back to the page you came from (every page except home and the ones with their own Back). */}
              <PageBack />
              {/* Voice typing (mic) on whichever note / text box is in use, on every page. */}
              <VoiceTyping />
              <Suspense fallback={<div className="py-4 text-sm text-charcoal/60" role="status">Loading page...</div>}>
                <Outlet />
              </Suspense>
            </main>
            <MobileTabBar onMenu={() => setMobileNavOpen(true)} />
          </>
        )}
      </div>
    </div>
  );
}
