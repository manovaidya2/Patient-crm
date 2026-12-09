import { lazy } from 'react';
import { Navigate, Route } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { isHrLogin } from './constants.js';
import HrGate from './components/HrGate.jsx';

const HrDashboard = lazy(() => import('./pages/HrDashboard.jsx'));
const Employees = lazy(() => import('./pages/Employees.jsx'));
const EmployeeProfile = lazy(() => import('./pages/EmployeeProfile.jsx'));
const HrTeam = lazy(() => import('./pages/HrTeam.jsx'));
const HrSettings = lazy(() => import('./pages/HrSettings.jsx'));

// The Super Admin (every system is theirs) and the HR team. Everyone else goes back to their own home; the server
// refuses them as well.
function HrOnly({ children }) {
  const { user } = useAuth();
  return user?.isSuperAdmin || isHrLogin(user) ? <HrGate>{children}</HrGate> : <Navigate to="/admin" replace />;
}
const page = (element) => <HrOnly>{element}</HrOnly>;

// The HR system's pages, inside /admin (so /admin/hr/...). Mounted in App.jsx.
export const hrRoutes = (
  <>
    <Route path="hr" element={page(<HrDashboard />)} />
    <Route path="hr/employees" element={page(<Employees />)} />
    <Route path="hr/employees/:id" element={page(<EmployeeProfile />)} />
    <Route path="hr/team" element={page(<HrTeam />)} />
    <Route path="hr/settings" element={page(<HrSettings />)} />
  </>
);
