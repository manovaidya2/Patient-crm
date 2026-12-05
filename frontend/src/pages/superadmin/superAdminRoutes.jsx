import { lazy } from 'react';
import { Navigate, Route } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';

const BusinessSystems = lazy(() => import('./BusinessSystems.jsx'));
const SystemHome = lazy(() => import('./SystemHome.jsx'));

// Only the Super Admin (the Operation Admin and everyone else go to the dashboard).
export function SuperAdminOnly({ children }) {
  const { user } = useAuth();
  return user?.isSuperAdmin ? children : <Navigate to="/admin" replace />;
}

// The Super Admin's pages, inside the /admin layout. A business system's own pages go here once built
// (see src/systems/registry.js).
export const superAdminRoutes = (
  <>
    <Route path="super/systems" element={<SuperAdminOnly><BusinessSystems /></SuperAdminOnly>} />
    <Route path="super/system/:key" element={<SuperAdminOnly><SystemHome /></SuperAdminOnly>} />
  </>
);
