const express = require('express');
const { hrAdminOnly } = require('../../middleware/hrAccess');
const letters = require('./controllers/letters');
const policies = require('./controllers/policies');
const exits = require('./controllers/exits');
const grievances = require('./controllers/grievances');
const culture = require('./controllers/culture');

// /api/hr/policy - Letters & Templates, Policies, Exit Management, Grievances, Culture & Engagement.
// Behind protect + hrAccess (the HR team and the Super Admin). hrAdminOnly: the HR Admin and the Super Admin.
// Nothing here deletes a record: templates and policies are archived, cases are closed.
const router = express.Router();

// Letters & Templates
router.get('/templates', letters.listTemplates);
router.post('/templates', hrAdminOnly, letters.createTemplate);
router.patch('/templates/:id', hrAdminOnly, letters.updateTemplate);
router.get('/letters/context', letters.letterContext);
router.get('/letters/candidates', letters.letterCandidates);
router.route('/letters').get(letters.listLetters).post(letters.issueLetter);
router.get('/letters/:id', letters.getLetter);
router.route('/letters/:id/signed').get(letters.downloadSigned).post(letters.uploadSigned);

// Policies and acknowledgements
router.route('/policies').get(policies.listPolicies).post(hrAdminOnly, policies.createPolicy);
router.get('/policies/acks', policies.ackGrid);
router.patch('/policies/:id', hrAdminOnly, policies.updatePolicy);
router.post('/policies/:id/acks', policies.setAck);

// Exit Management
router.put('/exits-library', hrAdminOnly, exits.saveExitLibrary);
router.route('/exits').get(exits.listExits).post(exits.createExit);
router.route('/exits/:id').get(exits.getExit).patch(exits.updateExit);
router.patch('/exits/:id/checklist', exits.tickChecklist);
router.put('/exits/:id/interview', exits.saveInterview);
router.put('/exits/:id/fnf', exits.saveFnf);
router.post('/exits/:id/fnf/submit', exits.submitFnf);
router.post('/exits/:id/fnf/approve', hrAdminOnly, exits.approveFnf);
router.post('/exits/:id/fnf/reject', hrAdminOnly, exits.rejectFnf);
router.post('/exits/:id/fnf/reopen', hrAdminOnly, exits.reopenFnf);
router.post('/exits/:id/close', exits.closeExit);
router.post('/exits/:id/withdraw', exits.withdrawExit);

// Grievances
router.route('/grievances').get(grievances.listGrievances).post(grievances.createGrievance);
router.patch('/grievances/:id', grievances.updateGrievance);

// Culture & Engagement
router.get('/culture', culture.getCulture);
router.put('/culture/lists', culture.saveLists);
router.post('/culture/kudos', culture.giveKudos);
router.post('/culture/pulse', culture.addPulse);
router.post('/culture/events', culture.addEvent);
router.patch('/culture/events/:id', culture.updateEvent);

module.exports = router;
