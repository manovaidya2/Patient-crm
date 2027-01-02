const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const dotenv = require('dotenv');
const path = require('path');
const http = require('http');
const { Server } = require('socket.io');

dotenv.config();

const connectDB = require('./src/config/db');
const { checkPdfRenderer } = require('./src/utils/simplePdf');
const { errorHandler } = require('./src/middleware/errorHandler');
const authRoutes = require('./src/routes/authRoutes');
const userRoutes = require('./src/routes/userRoutes');
const patientRoutes = require('./src/routes/patientRoutes');
const webhookRoutes = require('./src/routes/webhookRoutes');
const scheduleRoutes = require('./src/routes/scheduleRoutes');
const medicineRoutes = require('./src/routes/medicineRoutes');
const courierRoutes = require('./src/routes/courierRoutes');
const transitRoutes = require('./src/routes/transitRoutes');
const accountRoutes = require('./src/routes/accountRoutes');
const adviceRoutes = require('./src/routes/adviceRoutes');
const worksheetRoutes = require('./src/routes/worksheetRoutes');
const crmChatRoutes = require('./src/routes/crmChatRoutes');
const speechRoutes = require('./src/routes/speechRoutes');
const digitalMarketingRoutes = require('./src/routes/digitalMarketingRoutes');
const packageNotBoughtRoutes = require('./src/routes/packageNotBoughtRoutes');
const bankRoutes = require('./src/routes/bankRoutes');
const appointmentManagementRoutes = require('./src/routes/appointmentManagementRoutes');
const knowledgeRoutes = require('./src/routes/knowledgeRoutes');
const receptionistChecklistRoutes = require('./src/routes/receptionistChecklistRoutes');
const clinicInventoryRoutes = require('./src/routes/clinicInventoryRoutes');
const recordRoomRoutes = require('./src/routes/recordRoomRoutes');
const postCounselingRoutes = require('./src/routes/postCounselingRoutes');
const { registerSalesSheetSocket } = require('./src/realtime/salesSheetSocket');
const { syncFixedColumns } = require('./src/utils/fixedColumns');

connectDB()
  // Records kept in memory are dropped the moment the database reports a change (utils/recordCache). Never throws.
  // The same report tells the open pages which record changed (realtime/recordSignal): only its kind and id.
  // Then, behind the scenes, the records that were in use before the restart are read into memory again, so the first
  // page after a restart is as quick as the second; records nobody asks for any more leave memory (keepWarm).
  .then(() => {
    const recordCache = require('./src/utils/recordCache');
    recordCache.watchChanges(undefined, { onChange: require('./src/realtime/recordSignal').recordSignal(() => app.get('io')) });
    recordCache.keepWarm();
  })
  .then(() => syncFixedColumns())
  .catch((error) => console.error(`Fixed appointment fields could not be synced: ${error.message}`))
  // Phases bought before each phase kept its own age get the patient's age once (only empty ones are filled).
  .then(() => require('./src/utils/jobStageMigration').migrateJobStages())
  .then((count) => { if (count) console.log(`Medicine jobs moved to the current stage list: ${count}`); })
  .catch((error) => console.error(`Medicine job stages could not be updated: ${error.message}`))
  .then(() => require('./src/utils/deletedPoJobs').cleanupDeletedPoJobs())
  .then((count) => { if (count) console.log(`Deleted purchase order medicine jobs removed: ${count}`); })
  .catch((error) => console.error(`Deleted PO medicine jobs could not be cleaned up: ${error.message}`))
  // Old medicine requests (before the fulfilment timeline) still waiting get their job, so they can be moved on.
  .then(() => require('./src/utils/oldRequestJobs').openJobsForOldRequests({ log: console.log }))
  .then(() => require('./src/utils/oldRequestJobs').settleOldJobs({ log: console.log }))
  .catch((error) => console.error(`Old medicine requests could not get their jobs: ${error.message}`))
  .then(() => require('./src/utils/phaseAge').backfillPhaseAges())
  .then((count) => { if (count) console.log(`Phase ages filled for ${count} patient(s)`); })
  .catch((error) => console.error(`Phase ages could not be filled: ${error.message}`))
  // Converted / not-purchased visits get Package Offered, Advance, Due and Status in reception details.
  .then(() => require('./src/utils/receptionPackage').backfillReceptionPackage())
  .then((count) => { if (count) console.log(`Reception package details filled for ${count} appointment(s)`); })
  .catch((error) => console.error(`Reception package details could not be filled: ${error.message}`));

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: process.env.CLIENT_URL || 'http://localhost:5173',
    credentials: true,
  },
});
app.set('io', io);
// After any save that changes pending work, every open page reloads its reminders and badges (live, no refresh). A
// single save is told at once; a run of saves is told at most once in 15 seconds, because every signal makes every
// open page ask the server again (measured 2026-12-29: these reloads were most of the API traffic).
const TASKS_CHANGED_EVERY_MS = 15 * 1000;
require('./src/utils/readCache').onCacheRefreshed(require('./src/utils/throttle').leadingTrailing(() => io.emit('tasks:changed'), TASKS_CHANGED_EVERY_MS));
registerSalesSheetSocket(io);

// Marketing has its own CORS and body limits. Keep Operations available while
// the separate Marketing connection and scheduler are starting.
const marketing = import('./marketing/server.js').then(async ({ default: router, startMarketing }) => {
  await startMarketing();
  return router;
}).catch((error) => {
  console.error('Marketing could not start:', error.message);
  return null;
});
app.use('/marketing', async (req, res, next) => {
  const router = await marketing;
  if (!router) return res.status(503).json({ success: false, message: 'Marketing is unavailable' });
  router(req, res, next);
});

app.use(
  cors({
    origin: process.env.CLIENT_URL || 'http://localhost:5173',
    credentials: true,
  })
);
app.use(express.json({ limit: '2mb' }));
// Any successful save empties the shared read cache of pending lists, so no screen shows old counts.
app.use(require('./src/utils/readCache').clearOnWrite);
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(express.text({ type: 'text/*', limit: '2mb' }));
if (process.env.NODE_ENV !== 'production') {
  app.use(morgan('dev'));
}

app.get('/api/health', (req, res) => {
  res.status(200).json({ success: true, message: 'CRM API is running' });
});

// Actually launches the PDF renderer's headless browser so a missing system Chromium
// dependency (common on a bare Linux host) shows up here instead of only being
// discoverable by reading server logs after a completion form is submitted.
app.get('/api/health/pdf', async (req, res) => {
  const result = await checkPdfRenderer();
  res.status(result.ok ? 200 : 503).json({ success: result.ok, ...result });
});

// Uploaded payment screenshots — served at http://<host>/uploads/payments/<file>
// Inventory templates are served by the authenticated soft-copy endpoint only.
app.use('/uploads/clinic-inventory', (req, res) => res.status(404).end());
app.use('/uploads/invoices', (req, res) => res.status(404).end());
// Signatures on digital purchase orders: never public (served to staff by /api/digital-po/:id/signature).
app.use('/uploads/digital-po', (req, res) => res.status(404).end());
// Call recordings from the staff phones: never public (served to the Admin, Manager and Doctor by /api/phone-calls/:id/recording).
app.use('/uploads/call-recordings', (req, res) => res.status(404).end());
// HR files (resumes, joining documents): never public (served to the HR team by /api/hr routes).
app.use('/uploads/hr', (req, res) => res.status(404).end());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/patients', patientRoutes);
app.use('/api/webhook', webhookRoutes);
// Calls from the staff phones' call app (one webhook for every phone) and the Admin's Calls page.
app.use('/api/phone-calls', require('./src/routes/phoneCallRoutes'));
app.use('/api/schedule', scheduleRoutes);
app.use('/api/medicine', medicineRoutes);
app.use('/api/courier', courierRoutes);
app.use('/api/transit', transitRoutes);
app.use('/api/care', require('./src/routes/careRoutes'));
app.use('/api/insights', require('./src/routes/insightsRoutes'));
app.use('/api/incoming-calls', require('./src/routes/incomingCallRoutes'));
app.use('/api/appointments-board', require('./src/routes/appointmentBoardRoutes'));
app.use('/api/expenses', require('./src/routes/expenseRoutes'));
app.use('/api/purchase-orders', require('./src/routes/purchaseOrderRoutes'));
// Digital purchase order: the parent's public link (no login) and the signature for staff.
app.use('/api/digital-po', require('./src/routes/digitalPoRoutes'));
app.use('/api/stocks', require('./src/routes/stockRoutes'));
app.use('/api/medicine-use', require('./src/routes/medicineUseRoutes'));
app.use('/api/control-room', require('./src/routes/controlRoomRoutes'));
app.use('/api/medicine-jobs', require('./src/routes/medicineJobRoutes'));
app.use('/api/treatment-papers', require('./src/routes/treatmentPaperRoutes'));
app.use('/api/formulation-master', require('./src/routes/formulationMasterRoutes'));
app.use('/api/tasks', require('./src/routes/taskRoutes'));
// Daily Work & Reports (each team's day, the reports to the manager). All of its code is in src/daily.
app.use('/api/daily', require('./src/daily/routes'));
// Performance (KRA & KPI): role cards and monthly scorecards, over every business system. Its code is in src/performance.
app.use('/api/performance', require('./src/performance/routes'));
app.use('/api/reception', require('./src/routes/receptionDeskRoutes'));
app.use('/api/accounts', accountRoutes);
app.use('/api/invoices', require('./src/routes/invoiceRoutes'));
app.use('/api/advice', adviceRoutes);
app.use('/api/worksheet', worksheetRoutes);
app.use('/api/crm-chat', crmChatRoutes);
app.use('/api/speech', speechRoutes);
app.use('/api/digital-marketing', digitalMarketingRoutes);
app.use('/api/patient-improvement', require('./src/routes/patientImprovementRoutes'));
app.use('/api/package-not-bought', packageNotBoughtRoutes);
app.use('/api/banks', bankRoutes);
// One address, two owners: the Sales Appointment Sheet (the Sales system, src/sales/sheet) and Reception's Appointment
// Management with the appointment form (Operation).
app.use('/api/sales-sheet', require('./src/sales/sheet/routes'));
app.use('/api/sales-sheet', appointmentManagementRoutes);
app.use('/api/enquiries', require('./src/routes/enquiryRoutes'));
app.use('/api/team-chat', require('./src/routes/teamChatRoutes'));
app.use('/api/knowledge', knowledgeRoutes);
app.use('/api/concern-library', require('./src/routes/concernLibraryRoutes'));
app.use('/api/next-phase', require('./src/routes/nextPhaseRoutes'));
app.use('/api/receptionist-checklist', receptionistChecklistRoutes);
app.use('/api/clinic-inventory', clinicInventoryRoutes);
app.use('/api/record-room', recordRoomRoutes);
app.use('/api/post-counseling', postCounselingRoutes);
app.use('/api/reception-registers', require('./src/routes/receptionRegisterRoutes'));
app.use('/api/crm-history', require('./src/routes/crmHistoryRoutes'));
// Super Admin: the business systems shown as tabs on top of the sidebar (Operation is the current CRM).
app.use('/api/platform', require('./src/routes/platformRoutes'));
// The HR business system (its own tab, Admin and HR role). All of its code is in src/hr.
app.use('/api/hr', require('./src/hr/routes'));
// The Sales business system (its own tab; its logins are made there by the Super Admin). Its code is in src/sales.
app.use('/api/sales', require('./src/sales/routes'));

// 404 handler for unknown routes
app.use((req, res) => {
  res.status(404).json({ success: false, message: 'Route not found' });
});

app.use(errorHandler);

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  require('./src/daily/scheduler').start(); // takes the day's reports at their times
  // HR: half an hour after the shift ends, a day not ended is ended and a day with no Start day becomes Absent.
  require('./src/hr/modules/attendance/dayClose').start(io);
  // Performance: tells the open pages when a scorecard is counted, and keeps the scorecards of a month that is over.
  require('./src/performance/service').start(io);
  // A report the system took by itself is said on the open Daily pages ("Morning report is in").
  require('./src/daily/service').onTaken((info) => { io.emit('daily:report', info); io.emit('daily:changed', { user: '' }); });
});
