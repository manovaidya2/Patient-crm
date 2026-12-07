import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import Login from './pages/Login.jsx';
import AdminLayout from './pages/admin/AdminLayout.jsx';
import EnquiryNotifications from './components/EnquiryNotifications.jsx';
import { superAdminRoutes } from './pages/superadmin/superAdminRoutes.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import { useAuth } from './context/AuthContext.jsx';
import { ADMIN_LAYOUT_ROLES, HR_ACCESS_ROLES, PATIENT_ACCESS_ROLES, ROLES, getDefaultRoute, isAdminLike } from './constants/roles.js';

const GenericDashboard = lazy(() => import('./pages/GenericDashboard.jsx'));
// The parent's digital purchase order link (no login).
const PublicPurchaseOrder = lazy(() => import('./pages/PublicPurchaseOrder.jsx'));
const Dashboard = lazy(() => import('./pages/admin/Dashboard.jsx'));
const StaffDashboard = lazy(() => import('./pages/admin/StaffDashboard.jsx'));
const TeamMembers = lazy(() => import('./pages/admin/TeamMembers.jsx'));
const AllPatients = lazy(() => import('./pages/admin/AllPatients.jsx'));
const InactivePatients = lazy(() => import('./pages/admin/InactivePatients.jsx'));
const PatientApprovals = lazy(() => import('./pages/admin/PatientApprovals.jsx'));
const ExceptionPayments = lazy(() => import('./pages/admin/ExceptionPayments.jsx'));
const PatientDetails = lazy(() => import('./pages/admin/PatientDetails.jsx'));
const PatientsByStage = lazy(() => import('./pages/admin/PatientsByStage.jsx'));
const Accounts = lazy(() => import('./pages/admin/Accounts.jsx'));
const Invoices = lazy(() => import('./pages/admin/Invoices.jsx'));
const Expenses = lazy(() => import('./pages/admin/Expenses.jsx'));
const PatientImprovement = lazy(() => import('./pages/admin/PatientImprovement.jsx'));
const Payments = lazy(() => import('./pages/admin/Payments.jsx'));
const FinancialLedger = lazy(() => import('./pages/admin/FinancialLedger.jsx'));
const Refunds = lazy(() => import('./pages/admin/Refunds.jsx'));
const ApprovedPayments = lazy(() => import('./pages/admin/ApprovedPayments.jsx'));
const MedicineRequests = lazy(() => import('./pages/admin/MedicineRequests.jsx'));
const MedicineMade = lazy(() => import('./pages/admin/MedicineMade.jsx'));
const MedicineInventory = lazy(() => import('./pages/admin/MedicineInventory.jsx'));
const ClinicInventory = lazy(() => import('./pages/admin/ClinicInventory.jsx'));
const CourierRequests = lazy(() => import('./pages/admin/CourierRequests.jsx'));
const SelfPickupSchedule = lazy(() => import('./pages/admin/SelfPickupSchedule.jsx'));
const TransitFollowUps = lazy(() => import('./pages/admin/TransitFollowUps.jsx'));
const IncomingCallLog = lazy(() => import('./pages/admin/IncomingCallLog.jsx'));
const ReadyNotDelivered = lazy(() => import('./pages/admin/ReadyNotDelivered.jsx'));
const Appointments = lazy(() => import('./pages/admin/Appointments.jsx'));
const ExpenseBook = lazy(() => import('./pages/admin/ExpenseBook.jsx'));
const TreatmentPapers = lazy(() => import('./pages/admin/TreatmentPapers.jsx'));
const SettingsPage = lazy(() => import('./pages/admin/Settings.jsx'));
const MedicineFinalCheck = lazy(() => import('./pages/admin/MedicineFinalCheck.jsx'));
const PurchaseOrders = lazy(() => import('./pages/admin/PurchaseOrders.jsx'));
const MedicineJobs = lazy(() => import('./pages/admin/MedicineJobs.jsx'));
const MedicineJobPage = lazy(() => import('./pages/admin/MedicineJob.jsx'));
const Stocks = lazy(() => import('./pages/admin/Stocks.jsx'));
const MedicineUse = lazy(() => import('./pages/admin/MedicineUse.jsx'));
const FormulationMasterPage = lazy(() => import('./pages/admin/FormulationMaster.jsx'));
const MyDay = lazy(() => import('./pages/admin/MyDay.jsx'));
const TeamPendingPage = lazy(() => import('./pages/admin/TeamPendingPage.jsx'));
const MEDICINE_JOB_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT, ROLES.IN_TRANSIT, ROLES.ASSISTANT_DOCTOR];
const FORMULATION_ROLES = [ROLES.ADMIN, ROLES.DOCTOR];
const STOCK_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT];
const PurchaseOrderDetail = lazy(() => import('./pages/admin/PurchaseOrderDetail.jsx'));
const PURCHASE_ORDER_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MANAGER, ROLES.POST_COUNSELOR, ROLES.IN_TRANSIT];
const MedicineExplanations = lazy(() => import('./pages/admin/MedicineExplanations.jsx'));
const CourierDelivered = lazy(() => import('./pages/admin/CourierDelivered.jsx'));
const RequestForAdvice = lazy(() => import('./pages/admin/RequestForAdvice.jsx'));
const AdviceGiven = lazy(() => import('./pages/admin/AdviceGiven.jsx'));
const PatientQueries = lazy(() => import('./pages/admin/PatientQueries.jsx'));
const CareSchedule = lazy(() => import('./pages/admin/CareSchedule.jsx'));
const ConcernLibrary = lazy(() => import('./pages/admin/ConcernLibrary.jsx'));
const NextPhase = lazy(() => import('./pages/admin/NextPhase.jsx'));
const CareSessionPage = lazy(() => import('./pages/admin/CareSessionPage.jsx'));
const Patient360 = lazy(() => import('./pages/admin/Patient360.jsx'));
const PccReport = lazy(() => import('./pages/admin/PccReport.jsx'));
const Worksheet = lazy(() => import('./pages/admin/Worksheet.jsx'));
const CrmChatGPT = lazy(() => import('./pages/admin/CrmChatGPT.jsx'));
const DigitalMarketing = lazy(() => import('./pages/admin/DigitalMarketing.jsx'));
const PackageNotBought = lazy(() => import('./pages/admin/PackageNotBought.jsx'));
const PostCounselingPatients = lazy(() => import('./pages/admin/PostCounselingPatients.jsx'));
const PostCounselingDone = lazy(() => import('./pages/admin/PostCounselingDone.jsx'));
const DigitalPurchaseOrders = lazy(() => import('./pages/admin/DigitalPurchaseOrders.jsx'));
const PhoneCalls = lazy(() => import('./pages/admin/PhoneCalls.jsx'));
const TreatmentNotGiven = lazy(() => import('./pages/admin/TreatmentNotGiven.jsx'));
const PackageNotBoughtDetails = lazy(() => import('./pages/admin/PackageNotBoughtDetails.jsx'));
const PaymentSettings = lazy(() => import('./pages/admin/PaymentSettings.jsx'));
const SalesWorkspace = lazy(() => import('./pages/SalesWorkspace.jsx'));
const ReceptionistDashboard = lazy(() => import('./pages/admin/ReceptionistDashboard.jsx'));
const ReceptionistHomeDashboard = lazy(() => import('./pages/admin/ReceptionistHomeDashboard.jsx'));
const ReceptionistChecklist = lazy(() => import('./pages/admin/ReceptionistChecklist.jsx'));
const Enquiries = lazy(() => import('./pages/admin/Enquiries.jsx'));
const TeamChat = lazy(() => import('./pages/admin/TeamChat.jsx'));
const KnowledgeLibrary = lazy(() => import('./pages/admin/KnowledgeLibrary.jsx'));
const RecordRoom = lazy(() => import('./pages/admin/RecordRoom.jsx'));
const RecordRoomOverdue = lazy(() => import('./pages/admin/RecordRoomOverdue.jsx'));
const ReceptionRegister = lazy(() => import('./pages/admin/ReceptionRegister.jsx'));
const CrmHistory = lazy(() => import('./pages/admin/CrmHistory.jsx'));
const HrDashboard = lazy(() => import('./pages/hr/HrDashboard.jsx'));
const HrCandidates = lazy(() => import('./pages/hr/HrCandidates.jsx'));
const HrCandidateDetails = lazy(() => import('./pages/hr/HrCandidateDetails.jsx'));
const HrCallRegister = lazy(() => import('./pages/hr/HrCallRegister.jsx'));
const HrRecruitmentPage = lazy(() => import('./pages/hr/HrRecruitmentPage.jsx'));
const HrOperationsPage = lazy(() => import('./pages/hr/HrOperationsPage.jsx'));
const HrLifecyclePage = lazy(() => import('./pages/hr/HrLifecyclePage.jsx'));
const HrReports = lazy(() => import('./pages/hr/HrReports.jsx'));
const HrWorksheet = lazy(() => import('./pages/hr/HrWorksheet.jsx'));
const HrIncidents = lazy(() => import('./pages/hr/HrIncidents.jsx'));
const HrClinicExpenses = lazy(() => import('./pages/hr/HrClinicExpenses.jsx'));

const WORKSHEET_ACCESS_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MANAGER, ROLES.ASSISTANT_DOCTOR];
const DASHBOARD_ACCESS_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MANAGER, ROLES.ASSISTANT_DOCTOR, ROLES.RECEPTIONIST];
const DIGITAL_MARKETING_ACCESS_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.ASSISTANT_DOCTOR, ROLES.DIGITAL_MARKETING];
const PATIENT_APPROVAL_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT];
const INACTIVE_PATIENTS_ROLES = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.POST_COUNSELOR];
const PACKAGE_NOT_BOUGHT_ROLES = [ROLES.ADMIN, ROLES.POST_COUNSELOR];

function App() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-cream">
        <p className="text-sm text-charcoal/55">Loading…</p>
      </div>
    );
  }

  return (
    <Suspense fallback={<div className="p-4 text-sm text-charcoal/60" role="status">Loading page...</div>}>
    {user?.role !== ROLES.HR && <EnquiryNotifications />}
    <Routes>
      <Route
        path="/login"
        element={user ? <Navigate to={getDefaultRoute(user.role)} replace /> : <Login />}
      />

      <Route
        path="/admin"
        element={
          <ProtectedRoute roles={ADMIN_LAYOUT_ROLES}>
            <AdminLayout />
          </ProtectedRoute>
        }
      >
        <Route path="hr" element={<ProtectedRoute roles={HR_ACCESS_ROLES}><HrDashboard /></ProtectedRoute>} />
        <Route path="hr/candidates" element={<ProtectedRoute roles={HR_ACCESS_ROLES}><HrCandidates /></ProtectedRoute>} />
        <Route path="hr/candidates/:id" element={<ProtectedRoute roles={HR_ACCESS_ROLES}><HrCandidateDetails /></ProtectedRoute>} />
        <Route path="hr/calls" element={<ProtectedRoute roles={HR_ACCESS_ROLES}><HrCallRegister /></ProtectedRoute>} />
        <Route path="hr/requirements" element={<ProtectedRoute roles={HR_ACCESS_ROLES}><HrRecruitmentPage mode="requirements" /></ProtectedRoute>} />
        <Route path="hr/job-descriptions" element={<ProtectedRoute roles={HR_ACCESS_ROLES}><HrRecruitmentPage mode="jds" /></ProtectedRoute>} />
        <Route path="hr/campaigns" element={<ProtectedRoute roles={HR_ACCESS_ROLES}><HrRecruitmentPage mode="campaigns" /></ProtectedRoute>} />
        <Route path="hr/interviews" element={<ProtectedRoute roles={HR_ACCESS_ROLES}><HrRecruitmentPage mode="interviews" /></ProtectedRoute>} />
        <Route path="hr/offers" element={<ProtectedRoute roles={HR_ACCESS_ROLES}><HrRecruitmentPage mode="offers" /></ProtectedRoute>} />
        <Route path="hr/onboarding" element={<ProtectedRoute roles={HR_ACCESS_ROLES}><HrRecruitmentPage mode="onboarding" /></ProtectedRoute>} />
        <Route path="hr/employees" element={<ProtectedRoute roles={HR_ACCESS_ROLES}><HrOperationsPage mode="employees" /></ProtectedRoute>} />
        <Route path="hr/attendance" element={<ProtectedRoute roles={HR_ACCESS_ROLES}><HrOperationsPage mode="attendance" /></ProtectedRoute>} />
        <Route path="hr/leaves" element={<ProtectedRoute roles={HR_ACCESS_ROLES}><HrOperationsPage mode="leaves" /></ProtectedRoute>} />
        <Route path="hr/holidays" element={<ProtectedRoute roles={HR_ACCESS_ROLES}><HrOperationsPage mode="holidays" /></ProtectedRoute>} />
        <Route path="hr/training" element={<ProtectedRoute roles={HR_ACCESS_ROLES}><HrOperationsPage mode="training" /></ProtectedRoute>} />
        <Route path="hr/policies" element={<ProtectedRoute roles={HR_ACCESS_ROLES}><HrOperationsPage mode="policies" /></ProtectedRoute>} />
        {['kpis', 'performance', 'appraisals', 'pip', 'grievances', 'payroll', 'exits'].map((mode) => <Route key={mode} path={`hr/${mode}`} element={<ProtectedRoute roles={HR_ACCESS_ROLES}><HrLifecyclePage mode={mode} /></ProtectedRoute>} />)}
        <Route path="hr/worksheet" element={<ProtectedRoute roles={HR_ACCESS_ROLES}><HrWorksheet /></ProtectedRoute>} />
        <Route path="hr/incidents"element={<ProtectedRoute roles={HR_ACCESS_ROLES}><HrIncidents /></ProtectedRoute>} />
        <Route path="hr/expenses"element={<ProtectedRoute roles={HR_ACCESS_ROLES}><HrClinicExpenses /></ProtectedRoute>} />
        <Route path="hr/reports"element={<ProtectedRoute roles={HR_ACCESS_ROLES}><HrReports /></ProtectedRoute>} />
        {/* Super Admin: Business Systems settings and each system's pages. */}
        {superAdminRoutes}
        <Route
          index
          element={
            <ProtectedRoute roles={DASHBOARD_ACCESS_ROLES}>
              {isAdminLike(user) || user?.role === ROLES.DOCTOR
                ? <Dashboard />
                : user?.role === ROLES.RECEPTIONIST
                  ? <ReceptionistHomeDashboard />
                  : <StaffDashboard />}
            </ProtectedRoute>
          }
        />
        <Route
          path="team"
          element={
            <ProtectedRoute role="admin">
              <TeamMembers />
            </ProtectedRoute>
          }
        />
        <Route
          path="history"
          element={
            <ProtectedRoute role="admin">
              <CrmHistory />
            </ProtectedRoute>
          }
        />
        <Route path="in-transit" element={<Navigate to="/admin/purchase-orders" replace />} />
        <Route path="purchase-orders" element={<ProtectedRoute roles={PURCHASE_ORDER_ROLES}><PurchaseOrders /></ProtectedRoute>} />
        <Route path="medicine-jobs" element={<ProtectedRoute roles={MEDICINE_JOB_ROLES}><MedicineJobs /></ProtectedRoute>} />
        <Route path="exception-payments" element={<ProtectedRoute roles={[ROLES.DOCTOR, ROLES.ADMIN]}><ExceptionPayments /></ProtectedRoute>} />
        <Route path="medicine-jobs/:id" element={<ProtectedRoute roles={MEDICINE_JOB_ROLES}><MedicineJobPage /></ProtectedRoute>} />
        <Route path="stocks" element={<ProtectedRoute roles={STOCK_ROLES}><Stocks /></ProtectedRoute>} />
        <Route path="medicine-use" element={<ProtectedRoute roles={STOCK_ROLES}><MedicineUse /></ProtectedRoute>} />
        <Route path="my-day" element={<ProtectedRoute roles={ADMIN_LAYOUT_ROLES}><MyDay /></ProtectedRoute>} />
        <Route path="team-pending" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.MANAGER]}><TeamPendingPage /></ProtectedRoute>} />
        <Route path="formulation-master" element={<ProtectedRoute roles={FORMULATION_ROLES}><FormulationMasterPage /></ProtectedRoute>} />
        <Route path="purchase-orders/:id" element={<ProtectedRoute roles={PURCHASE_ORDER_ROLES}><PurchaseOrderDetail /></ProtectedRoute>} />
        <Route path="medicine-explanations" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.ASSISTANT_DOCTOR]}><MedicineExplanations /></ProtectedRoute>} />
        <Route path="patient-queries" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.ASSISTANT_DOCTOR]}><PatientQueries /></ProtectedRoute>} />
        <Route path="care-schedule" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR, ROLES.ASSISTANT_DOCTOR]}><CareSchedule /></ProtectedRoute>} />
        <Route path="next-phase" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.MANAGER, ROLES.ASSISTANT_DOCTOR]}><NextPhase /></ProtectedRoute>} />
        <Route path="concern-library" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.MANAGER, ROLES.ASSISTANT_DOCTOR]}><ConcernLibrary /></ProtectedRoute>} />
        <Route path="patient-360" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR, ROLES.ASSISTANT_DOCTOR, ROLES.POST_COUNSELOR]}><Patient360 /></ProtectedRoute>} />
        <Route path="pcc-report" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR, ROLES.ASSISTANT_DOCTOR]}><PccReport /></ProtectedRoute>} />
        <Route path="care-schedule/session/:id" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR, ROLES.ASSISTANT_DOCTOR]}><CareSessionPage /></ProtectedRoute>} />
        <Route path="treatment-delivery" element={<Navigate to="/admin/care-schedule" replace />} />
        <Route path="invoices" element={<Navigate to="/admin/invoices/final-bill" replace />} />
        <Route path="invoices/final-bill" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.POST_COUNSELOR, ROLES.DOCTOR, ROLES.RECEPTIONIST]}><Invoices type="final-bill" /></ProtectedRoute>} />
        <Route path="invoices/consultation" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.POST_COUNSELOR, ROLES.DOCTOR, ROLES.RECEPTIONIST]}><Invoices type="consultation" /></ProtectedRoute>} />
        <Route path="invoices/part-payment" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.POST_COUNSELOR, ROLES.DOCTOR, ROLES.RECEPTIONIST]}><Invoices type="part-payment" /></ProtectedRoute>} />
        <Route
          path="payment-settings"
          element={
            <ProtectedRoute role="admin">
              <PaymentSettings />
            </ProtectedRoute>
          }
        />
        <Route
          path="worksheet"
          element={
            <ProtectedRoute roles={WORKSHEET_ACCESS_ROLES}>
              <Worksheet />
            </ProtectedRoute>
          }
        />
        <Route
          path="digital-marketing"
          element={
            <ProtectedRoute roles={DIGITAL_MARKETING_ACCESS_ROLES}>
              <DigitalMarketing />
            </ProtectedRoute>
          }
        />
        <Route
          path="chatgpt"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.DOCTOR]}>
              <CrmChatGPT />
            </ProtectedRoute>
          }
        />
        <Route
          path="payments"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT, ROLES.POST_COUNSELOR]}>
              <Payments />
            </ProtectedRoute>
          }
        />
        <Route path="accounts/refunds" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT]}><Refunds /></ProtectedRoute>} />
        <Route path="accounts/consultations" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.DOCTOR, ROLES.RECEPTIONIST]}><FinancialLedger key="consultation" kind="consultation" /></ProtectedRoute>} />
        <Route path="accounts/treatment" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT]}><FinancialLedger key="treatment" kind="treatment" /></ProtectedRoute>} />
        <Route
          path="approved-payments"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.DOCTOR, ROLES.IN_TRANSIT, ROLES.POST_COUNSELOR]}>
              <ApprovedPayments />
            </ProtectedRoute>
          }
        />
        <Route
          path="accounts"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.DOCTOR, ROLES.RECEPTIONIST]}>
              <Accounts />
            </ProtectedRoute>
          }
        />
        <Route
          path="accounts/income"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.DOCTOR, ROLES.RECEPTIONIST]}>
              <Navigate to="/admin/accounts" replace />
            </ProtectedRoute>
          }
        />
        <Route
          path="accounts/expenses"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.DOCTOR, ROLES.RECEPTIONIST]}>
              <Expenses />
            </ProtectedRoute>
          }
        />
        <Route
          path="medicine-requests"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT]}>
              <MedicineRequests />
            </ProtectedRoute>
          }
        />
        <Route
          path="medicine-made"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT]}>
              <MedicineMade />
            </ProtectedRoute>
          }
        />
        <Route
          path="medicine-inventory"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN]}>
              <MedicineInventory />
            </ProtectedRoute>
          }
        />
        <Route path="clinic-inventory" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.RECEPTIONIST]}><ClinicInventory /></ProtectedRoute>} />
        <Route path="visitors" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.RECEPTIONIST]}><ReceptionRegister key="visitors" kind="visitors" /></ProtectedRoute>} />
        <Route path="incoming-couriers" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.RECEPTIONIST]}><ReceptionRegister key="incoming-couriers" kind="incoming-couriers" /></ProtectedRoute>} />
        <Route path="outgoing-couriers" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.RECEPTIONIST]}><ReceptionRegister key="outgoing-couriers" kind="outgoing-couriers" /></ProtectedRoute>} />
        <Route
          path="courier"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.IN_TRANSIT]}>
              <CourierRequests />
            </ProtectedRoute>
          }
        />
        <Route path="final-check" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.ASSISTANT_DOCTOR]}><MedicineFinalCheck /></ProtectedRoute>} />
        <Route path="settings" element={<ProtectedRoute roles={[ROLES.ADMIN]}><SettingsPage /></ProtectedRoute>} />
        <Route path="treatment-papers" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.MEDICINE_DEPARTMENT]}><TreatmentPapers /></ProtectedRoute>} />
        <Route path="self-pickup-schedule" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.IN_TRANSIT]}><SelfPickupSchedule /></ProtectedRoute>} />
        <Route path="transit-follow-ups" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.IN_TRANSIT]}><TransitFollowUps /></ProtectedRoute>} />
        <Route path="incoming-calls" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.IN_TRANSIT]}><IncomingCallLog /></ProtectedRoute>} />
        <Route path="appointments" element={<ProtectedRoute roles={Object.values(ROLES)}><Appointments /></ProtectedRoute>} />
        {/* Expenses & vouchers: Reception (clinic), Medicine Department (purchases), Admin / Doctor (all). */}
        <Route path="clinic-expenses" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.DOCTOR, ROLES.RECEPTIONIST]}><ExpenseBook key="clinic" view="clinic" /></ProtectedRoute>} />
        <Route path="medicine-purchases" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT]}><ExpenseBook key="medicine" view="medicine" /></ProtectedRoute>} />
        <Route path="all-expenses" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.DOCTOR]}><ExpenseBook key="all" view="all" /></ProtectedRoute>} />
        <Route path="ready-not-delivered" element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.IN_TRANSIT, ROLES.DOCTOR]}><ReadyNotDelivered /></ProtectedRoute>} />
        <Route
          path="courier-delivered"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.IN_TRANSIT]}>
              <CourierDelivered />
            </ProtectedRoute>
          }
        />
        <Route
          path="request-for-advice"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.DOCTOR]}>
              <RequestForAdvice />
            </ProtectedRoute>
          }
        />
        <Route
          path="advice-given"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.DOCTOR]}>
              <AdviceGiven />
            </ProtectedRoute>
          }
        />
        <Route
          path="patients"
          element={
            <ProtectedRoute roles={[...PATIENT_ACCESS_ROLES, ROLES.RECEPTIONIST, ROLES.SALES_TEAM]}>
              <AllPatients />
            </ProtectedRoute>
          }
        />
        <Route
          path="inactive-patients"
          element={
            <ProtectedRoute roles={INACTIVE_PATIENTS_ROLES}>
              <InactivePatients />
            </ProtectedRoute>
          }
        />
        <Route
          path="treatment-not-given"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.POST_COUNSELOR, ROLES.DOCTOR, ROLES.MANAGER]}>
              <TreatmentNotGiven />
            </ProtectedRoute>
          }
        />
        <Route
          path="digital-po"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.POST_COUNSELOR, ROLES.DOCTOR, ROLES.MANAGER]}>
              <DigitalPurchaseOrders />
            </ProtectedRoute>
          }
        />
        <Route
          path="phone-calls"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN]}>
              <PhoneCalls />
            </ProtectedRoute>
          }
        />
        <Route
          path="post-counseling-done"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.POST_COUNSELOR, ROLES.DOCTOR, ROLES.MANAGER]}>
              <PostCounselingDone />
            </ProtectedRoute>
          }
        />
        <Route
          path="post-counseling-patients"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.POST_COUNSELOR, ROLES.DOCTOR, ROLES.MANAGER]}>
              <PostCounselingPatients />
            </ProtectedRoute>
          }
        />
        <Route
          path="package-not-bought"
          element={
            <ProtectedRoute roles={PACKAGE_NOT_BOUGHT_ROLES}>
              <PackageNotBought />
            </ProtectedRoute>
          }
        />
        <Route
          path="package-not-bought/:id"
          element={
            <ProtectedRoute roles={PACKAGE_NOT_BOUGHT_ROLES}>
              <PackageNotBoughtDetails />
            </ProtectedRoute>
          }
        />
        <Route
          path="patient-approvals"
          element={
            <ProtectedRoute roles={PATIENT_APPROVAL_ROLES}>
              <PatientApprovals />
            </ProtectedRoute>
          }
        />
        <Route
          path="patients/:id"
          element={
            <ProtectedRoute roles={[...PATIENT_ACCESS_ROLES, ROLES.RECEPTIONIST, ROLES.SALES_TEAM]}>
              <PatientDetails />
            </ProtectedRoute>
          }
        />
        <Route
          path="stages"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.DOCTOR]}>
              <Navigate to="/admin/stages/1" replace />
            </ProtectedRoute>
          }
        />
               <Route
          path="stages/:stage"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.DOCTOR]}>
              <PatientsByStage />
            </ProtectedRoute>
          }
        />
        {/* Follow-ups and family sessions are one page now (the Care Schedule); the old lists are its "Old records" tab. */}
        <Route path="followups" element={<Navigate to="/admin/care-schedule?tab=old&type=followup" replace />} />
        <Route
          path="appointment-management"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.RECEPTIONIST, ROLES.SALES_TEAM]}>
              <ReceptionistDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="receptionist-checklist"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.DOCTOR, ROLES.RECEPTIONIST]}>
              <ReceptionistChecklist />
            </ProtectedRoute>
          }
        />
        <Route
          path="patient-queries"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.RECEPTIONIST]}>
              <Navigate to="/admin/enquiries" replace />
            </ProtectedRoute>
          }
        />
        <Route path="team-chat" element={<ProtectedRoute roles={ADMIN_LAYOUT_ROLES.filter((role) => role !== ROLES.HR)}><TeamChat /></ProtectedRoute>} />
        <Route
          path="enquiries"
          element={<ProtectedRoute roles={ADMIN_LAYOUT_ROLES.filter((role) => role !== ROLES.HR)}><Enquiries /></ProtectedRoute>}
        />
        <Route
          path="knowledge-library"
          element={
            <ProtectedRoute roles={ADMIN_LAYOUT_ROLES.filter((role) => role !== ROLES.HR)}>
              <KnowledgeLibrary />
            </ProtectedRoute>
          }
        />
        <Route
          path="knowledge-library/:categoryId"
          element={
            <ProtectedRoute roles={ADMIN_LAYOUT_ROLES.filter((role) => role !== ROLES.HR)}>
              <KnowledgeLibrary />
            </ProtectedRoute>
          }
        />
        <Route
          path="record-room-overdue"
          element={<ProtectedRoute roles={[ROLES.ADMIN, ROLES.MANAGER]}><RecordRoomOverdue /></ProtectedRoute>}
        />
        <Route
          path="record-room/*"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.MANAGER, ROLES.RECEPTIONIST]}>
              <RecordRoom />
            </ProtectedRoute>
          }
        />
        <Route path="family-sessions" element={<Navigate to="/admin/care-schedule?tab=old&type=family" replace />} />
        <Route
          path="patient-improvement"
          element={
            <ProtectedRoute roles={[ROLES.ADMIN, ROLES.DOCTOR, ROLES.MANAGER, ROLES.ASSISTANT_DOCTOR, ROLES.DIGITAL_MARKETING]}>
              <PatientImprovement />
            </ProtectedRoute>
          }
        />
      </Route>

      <Route
        path="/sales"
        element={
          <ProtectedRoute roles={[ROLES.ADMIN, ROLES.SALES_TEAM, ROLES.RECEPTIONIST]}>
            <SalesWorkspace />
          </ProtectedRoute>
        }
      />

      <Route
        path="/dashboard"
        element={
          <ProtectedRoute>
            <GenericDashboard />
          </ProtectedRoute>
        }
      />

      <Route path="/po/:token" element={<PublicPurchaseOrder />} />
      <Route path="/" element={<Navigate to={user ? getDefaultRoute(user.role) : '/login'} replace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </Suspense>
  );
}

export default App;
