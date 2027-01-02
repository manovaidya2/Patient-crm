// The Sales business system (asked 2026-12-19): its own tab under the Super Admin, like HR, so that Sales can get its
// own rules later. Sales people work the way they did: they add appointments, a confirmed appointment goes to
// Operation (Appointment Management), and they still see what Operation does with it afterwards.
// All Sales code lives in this folder: the system itself (logins, access), and the Sales Appointment Sheet (./sheet).
// The two doors between Sales and Operation: ./connectors/operation.js (what Sales uses of Operation) and
// ./forOperation.js (what Operation uses of Sales).
// This file needs nothing from the rest of the app, so the shared role and platform lists can read it.
const SALES_SYSTEM_KEY = 'sales';

// The stored role value stays 'sales_team', so every login made before Sales became its own system belongs to it
// without any change in the database, and old records still show who did the work.
const SALES_ROLES = { TEAM: 'sales_team' };
const SALES_ROLE_LIST = [SALES_ROLES.TEAM];
const SALES_ROLE_LABELS = { [SALES_ROLES.TEAM]: 'Sales Team' };

// Who a signed-in person is inside Sales. The Super Admin owns every business system.
const SALES_LEVELS = { OWNER: 'owner', STAFF: 'staff' };

// The API outside /api/sales a Sales login works with (each route keeps its own role check):
// /api/sales-sheet - the Sales Appointment Sheet's own address (./sheet/routes.js), shared with Reception's
// Appointment Management and the appointment form;
// and of Operation: the patient list and page (view only), OPD Sheets, the reception desk read, their pending work and
// reminders, their daily work and reports, Enquiries, Team Chat, the Knowledge Library, voice typing, and their own
// Start / End of the day. Nothing else of Operation opens for a Sales login.
const SALES_OPERATION_API = [
  '/api/sales-sheet',
  '/api/patients',
  '/api/appointments-board',
  '/api/reception',
  '/api/tasks',
  '/api/schedule',
  '/api/daily',
  '/api/enquiries',
  '/api/team-chat',
  '/api/knowledge',
  '/api/speech',
  '/api/hr/self',
];

// What other teams usually need from a Sales person: the query types shown in Team Chat when a query is raised to one
// (Team Chat adds "Other" itself). Each gives the subject and a starting message.
const SALES_QUERY_TYPES = [
  { key: 'lead', label: 'Lead / enquiry details', subject: 'Lead details', message: 'About this lead / enquiry:' },
];

// The pages whose open work counts as the Sales team's own pending work in the Admin / Manager's team view.
const SALES_PENDING_PAGES = ['/admin/enquiries'];

module.exports = { SALES_SYSTEM_KEY, SALES_ROLES, SALES_ROLE_LIST, SALES_ROLE_LABELS, SALES_LEVELS, SALES_OPERATION_API, SALES_QUERY_TYPES, SALES_PENDING_PAGES };
