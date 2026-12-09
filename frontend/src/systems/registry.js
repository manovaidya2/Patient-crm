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
import { HR_MODULE } from '../hr/nav.js';

// HR: its pages are in src/hr (its own folder), its routes are mounted in App.jsx.
export const SYSTEM_MODULES = { hr: HR_MODULE };

export const systemModule = (key) => SYSTEM_MODULES[key] || null;
