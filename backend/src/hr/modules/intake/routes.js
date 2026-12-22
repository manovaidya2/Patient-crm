const express = require('express');
const { hrAdminOnly } = require('../../middleware/hrAccess');
const { hrUpload, hrPdfUpload } = require('../../utils/upload');
const c = require('./controllers');

// /api/hr/intake - Manpower & JDs, Job Posts & Sourcing, Candidates. Already behind protect + hrAccess.
// Approving and cancelling a manpower request is for the HR Admin and the Super Admin. Nothing here deletes a record.
const router = express.Router();

router.get('/meta', c.meta);

router.route('/requests').get(c.listRequests).post(c.createRequest);
router.patch('/requests/:id', c.updateRequest);
router.post('/requests/:id/approve', hrAdminOnly, c.approveRequest);
router.post('/requests/:id/cancel', hrAdminOnly, c.cancelRequest);
router.post('/requests/:id/send-back', hrAdminOnly, c.sendBackRequest);
router.post('/requests/:id/resubmit', c.resubmitRequest);
router.post('/requests/:id/seen', c.seenRequest);

// A JD can carry its PDF: sent with the form when the JD is added or edited (stored compressed), downloaded by HR.
const jdPdf = hrPdfUpload('jds');
router.route('/jds').get(c.listJds).post(jdPdf, c.createJd);
router.patch('/jds/:id', jdPdf, c.updateJd);
router.get('/jds/:id/pdf', c.downloadJdPdf);

router.route('/posts').get(c.listPosts).post(c.createPost);
router.patch('/posts/:id', c.updatePost);
router.get('/channels', c.channelReport);
router.post('/ads', c.createAd);
router.patch('/ads/:id', c.updateAd);
router.post('/ads/:id/approve', hrAdminOnly, c.approveAd);
router.post('/ads/:id/reject', hrAdminOnly, c.rejectAd);
router.post('/ads/:id/send-back', hrAdminOnly, c.sendBackAd);
router.post('/ads/:id/resubmit', c.resubmitAd);
router.post('/ads/:id/seen', c.seenAd);

router.route('/candidates').get(c.listCandidates).post(c.createCandidate);
router.route('/candidates/:id').get(c.getCandidate).patch(c.updateCandidate);
router.post('/candidates/:id/move', c.moveCandidate);
router.post('/candidates/:id/stage', c.changeStage);
router.post('/candidates/:id/do-not-hire', hrAdminOnly, c.setDoNotHire);
router.post('/candidates/:id/calls', c.logCall);
router.put('/candidates/:id/pre-form', c.savePreForm);
router.post('/candidates/:id/resume', hrUpload('resumes').single('file'), c.uploadResume);
router.get('/candidates/:id/resume', c.downloadResume);

module.exports = router;
