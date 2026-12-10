// What this module tells the shared HR pages (HR Dashboard, Owner Control Room, journey bars, Employee 360°).
// Every function is optional to call and must never throw for missing data: return zeros / empty lists.

// Counts for the journey bars (keys listed in ../../services/journey.js).
const journey = async () => ({});
// Things waiting for the HR Admin / Super Admin to approve:
// [{ kind, id, title, detail, link, approvePath, rejectPath }]  (paths are under /api, e.g. '/hr/intake/requests/ID/approve')
const approvals = async () => [];
// Work due for HR today: [{ tone: 'bad' | 'warn' | 'info', text, link }]
const inbox = async () => [];
// This module's records of one person (HR record id), for Employee 360°: { [tabKey]: any }
const forEmployee = async () => ({});

module.exports = { journey, approvals, inbox, forEmployee };
