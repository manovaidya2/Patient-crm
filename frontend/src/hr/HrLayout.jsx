import { Suspense, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { LogOut, Menu } from 'lucide-react';
import Sidebar from '../components/Sidebar.jsx';
import BrandLogo from '../components/BrandLogo.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import DayClock from './components/DayClock.jsx';
import SurpriseCheckBanner from './components/SurpriseCheckBanner.jsx';

// The frame of the app for an HR login (HR Admin, HR): the same sidebar as everyone, showing only the HR menu, and
// none of the Operation system's bells, alarms and pending work. The Super Admin opens HR inside the main layout.
export default function HrLayout() {
  const { logout } = useAuth();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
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
            <span className="font-display text-[11px] font-bold leading-4">Manovaidya<span className="block font-medium">HR System</span></span>
          </span>
          <button type="button" onClick={logout} aria-label="Log out" className="-mr-1 shrink-0 p-2 text-teal-100/80 hover:text-offwhite-100"><LogOut size={18} /></button>
        </div>
        <SurpriseCheckBanner />
        <div className="flex justify-center px-3 pt-2 md:justify-end md:px-8 md:pt-3"><DayClock /></div>
        <main className="app-content min-w-0 w-full flex-1 p-3 pb-12 sm:p-8 sm:pt-4">
          <Suspense fallback={<div className="py-4 text-sm text-charcoal/60" role="status">Loading page...</div>}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
