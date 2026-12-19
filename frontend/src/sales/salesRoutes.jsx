import { lazy } from 'react';
import { Navigate, Route } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import ProtectedRoute from '../components/ProtectedRoute.jsx';
import { ROLES } from '../constants/roles.js';
import { SALES_FIRST_PAGE, SALES_SHEET } from './constants.js';

const SalesHome = lazy(() => import('./pages/SalesHome.jsx'));
const TeamAccess = lazy(() => import('./pages/TeamAccess.jsx'));
const SalesSheet = lazy(() => import('./pages/SalesSheet.jsx'));

// The Sales system's own pages are the Super Admin's (the Sales home, and Team & Access where the Sales logins are
// made). A Sales login goes to its first page; everyone else to their own home. The server refuses them as well.
function SalesOwnerOnly({ children }) {
  const { user } = useAuth();
  if (user?.isSuperAdmin) return children;
  return <Navigate to={user?.system === 'sales' ? SALES_FIRST_PAGE : '/admin'} replace />;
}
const page = (Page) => <SalesOwnerOnly><Page /></SalesOwnerOnly>;

// The Sales Appointment Sheet: a full page of its own, outside the layouts (so /sales, the address it always had).
// The Sales team works in it, and so do Reception and the Admin (the Manager as the Admin). Mounted in App.jsx.
export const salesSheetRoute = (
  <Route path={SALES_SHEET} element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.SALES_TEAM, ROLES.RECEPTIONIST]}><SalesSheet /></ProtectedRoute>} />
);

// Inside /admin (so /admin/sales/...). Mounted in App.jsx.
export const salesRoutes = (
  <>
    <Route path="sales" element={page(SalesHome)} />
    <Route path="sales/access" element={page(TeamAccess)} />
  </>
);
