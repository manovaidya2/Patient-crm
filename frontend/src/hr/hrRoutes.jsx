import { lazy } from 'react';
import { Navigate, Route } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { HR_HOME, isHrAdminUser, isHrLogin } from './constants.js';
import HrGate from './components/HrGate.jsx';

const L = {
  // Admin panel (HR Admin and Super Admin only).
  ControlRoom: lazy(() => import('./modules/core/ControlRoom.jsx')),
  Approvals: lazy(() => import('./modules/admin/Approvals.jsx')),
  TeamWork: lazy(() => import('./modules/admin/TeamWork.jsx')),
  HiringControl: lazy(() => import('./modules/admin/HiringControl.jsx')),
  PoliciesGrievances: lazy(() => import('./modules/admin/PoliciesGrievances.jsx')),
  Reports: lazy(() => import('./modules/core/Reports.jsx')),
  HrScorecard: lazy(() => import('./modules/ops/HrScorecard.jsx')),
  HrSettings: lazy(() => import('./modules/ops/HrSettings.jsx')),
  ActivityLog: lazy(() => import('./modules/ops/ActivityLog.jsx')),
  DeletedRecords: lazy(() => import('./modules/admin/DeletedRecords.jsx')),
  RolesAccess: lazy(() => import('./modules/ops/RolesAccess.jsx')),
  // HR panel.
  HrDashboard: lazy(() => import('./modules/core/HrDashboard.jsx')),
  MyDay: lazy(() => import('./modules/ops/MyDay.jsx')),
  MyRequests: lazy(() => import('./modules/core/MyRequests.jsx')),
  FloorRounds: lazy(() => import('./modules/ops/FloorRounds.jsx')),
  ManpowerJds: lazy(() => import('./modules/intake/ManpowerJds.jsx')),
  JobPosts: lazy(() => import('./modules/intake/JobPosts.jsx')),
  Candidates: lazy(() => import('./modules/intake/Candidates.jsx')),
  CandidateDetail: lazy(() => import('./modules/intake/CandidateDetail.jsx')),
  Interviews: lazy(() => import('./modules/interviews/Interviews.jsx')),
  ConductInterview: lazy(() => import('./modules/interviews/ConductInterview.jsx')),
  Offers: lazy(() => import('./modules/interviews/Offers.jsx')),
  Onboarding: lazy(() => import('./modules/joining/Onboarding.jsx')),
  Training: lazy(() => import('./modules/joining/Training.jsx')),
  Employees: lazy(() => import('./modules/core/Employees.jsx')),
  EmployeeProfile: lazy(() => import('./modules/core/EmployeeProfile.jsx')),
  Attendance: lazy(() => import('./modules/attendance/Attendance.jsx')),
  Payroll: lazy(() => import('./modules/attendance/Payroll.jsx')),
  Performance: lazy(() => import('./modules/joining/Performance.jsx')),
  // The KRA & KPI role cards and scorecards (a layer over every system: src/performance).
  KraKpi: lazy(() => import('../performance/Performance.jsx')),
  Letters: lazy(() => import('./modules/policy/Letters.jsx')),
  Policies: lazy(() => import('./modules/policy/Policies.jsx')),
  Exits: lazy(() => import('./modules/policy/Exits.jsx')),
  Grievances: lazy(() => import('./modules/policy/Grievances.jsx')),
  Culture: lazy(() => import('./modules/policy/Culture.jsx')),
  MyAccount: lazy(() => import('./modules/core/MyAccount.jsx')),
};

// The Super Admin (every system is theirs) and the HR team. Everyone else goes back to their own home; the server
// refuses them as well. `admin`: an Admin panel page, for the HR Admin and the Super Admin only.
function HrOnly({ admin = false, children }) {
  const { user } = useAuth();
  if (!(user?.isSuperAdmin || isHrLogin(user))) return <Navigate to="/admin" replace />;
  if (admin && !isHrAdminUser(user)) return <Navigate to={HR_HOME} replace />;
  return <HrGate>{children}</HrGate>;
}
const page = (Page, admin = false) => <HrOnly admin={admin}><Page /></HrOnly>;

// The HR system's pages, inside /admin (so /admin/hr/...). Mounted in App.jsx.
export const hrRoutes = (
  <>
    <Route path="hr/control-room" element={page(L.ControlRoom, true)} />
    <Route path="hr/approvals" element={page(L.Approvals, true)} />
    <Route path="hr/team-work" element={page(L.TeamWork, true)} />
    <Route path="hr/hiring-control" element={page(L.HiringControl, true)} />
    <Route path="hr/policies-admin" element={page(L.PoliciesGrievances, true)} />
    <Route path="hr/reports" element={page(L.Reports, true)} />
    <Route path="hr/scorecard" element={page(L.HrScorecard, true)} />
    {/* Proof of work was taken out (2026-12-11): the old address opens HR Team Work. */}
    <Route path="hr/verify" element={<Navigate to="/admin/hr/team-work" replace />} />
    <Route path="hr/settings" element={page(L.HrSettings, true)} />
    <Route path="hr/activity" element={page(L.ActivityLog, true)} />
    <Route path="hr/deleted" element={page(L.DeletedRecords, true)} />
    <Route path="hr/access" element={page(L.RolesAccess, true)} />
    <Route path="hr/team" element={<Navigate to="/admin/hr/access" replace />} />

    <Route path="hr" element={page(L.HrDashboard)} />
    <Route path="hr/my-day" element={page(L.MyDay)} />
    <Route path="hr/my-requests" element={page(L.MyRequests)} />
    <Route path="hr/rounds" element={page(L.FloorRounds)} />
    <Route path="hr/manpower" element={page(L.ManpowerJds)} />
    <Route path="hr/posts" element={page(L.JobPosts)} />
    <Route path="hr/candidates" element={page(L.Candidates)} />
    <Route path="hr/candidates/:id" element={page(L.CandidateDetail)} />
    <Route path="hr/interviews" element={page(L.Interviews)} />
    <Route path="hr/interviews/:id/conduct" element={page(L.ConductInterview)} />
    <Route path="hr/offers" element={page(L.Offers)} />
    <Route path="hr/onboarding" element={page(L.Onboarding)} />
    <Route path="hr/training" element={page(L.Training)} />
    <Route path="hr/employees" element={page(L.Employees)} />
    <Route path="hr/employees/:id" element={page(L.EmployeeProfile)} />
    <Route path="hr/attendance" element={page(L.Attendance)} />
    <Route path="hr/payroll" element={page(L.Payroll)} />
    <Route path="hr/performance" element={page(L.Performance)} />
    <Route path="hr/kra-kpi" element={page(L.KraKpi)} />
    <Route path="hr/letters" element={page(L.Letters)} />
    <Route path="hr/policies" element={page(L.Policies)} />
    <Route path="hr/exits" element={page(L.Exits)} />
    <Route path="hr/grievances" element={page(L.Grievances)} />
    <Route path="hr/culture" element={page(L.Culture)} />
    <Route path="hr/account" element={page(L.MyAccount)} />
  </>
);
