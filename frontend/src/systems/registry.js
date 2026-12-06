import { Megaphone } from 'lucide-react';

// Business systems whose pages are built in code, by their code name (shown in Super Admin settings > Business
// Systems). Operation is the current CRM and uses the main sidebar, so it is not listed here.
//
// To build a new system, e.g. Marketing (code name "marketing"):
//   1. Put its pages in src/pages/systems/marketing/ and add their routes in src/pages/superadmin/superAdminRoutes.jsx
//      under /admin/marketing/... (wrapped in SuperAdminOnly, or the system's own role check).
//   2. Add it here:
//        marketing: {
//          basePath: '/admin/marketing',          // its pages keep the Marketing tab selected
//          home: '/admin/marketing',              // where its tab opens
//          navItems: [{ to: '/admin/marketing', icon: Megaphone, label: 'Marketing Dashboard', end: true }, ...],
//        },
// A system without an entry opens its "not built yet" home page.
export const MARKETING_HOME = '/admin/super/system/marketing';
export const MARKETING_SYSTEM = { key: 'marketing', name: 'Marketing', isActive: true };

export const marketingModuleUrl = ({ embedded = false } = {}) => {
  const apiUrl = new URL(import.meta.env.VITE_API_URL || 'http://localhost:5019/api', window.location.origin);
  const url = new URL(import.meta.env.VITE_MARKETING_URL || '/marketing/', apiUrl.origin);
  if (embedded) url.searchParams.set('embedded', '1');
  else url.searchParams.delete('embedded');
  return url;
};

export const SYSTEM_MODULES = {
  marketing: {
    basePath: MARKETING_HOME,
    home: MARKETING_HOME,
    navItems: [{ to: MARKETING_HOME, icon: Megaphone, label: 'Marketing CRM', end: true }],
  },
};

export const systemModule = (key) => SYSTEM_MODULES[key] || null;
