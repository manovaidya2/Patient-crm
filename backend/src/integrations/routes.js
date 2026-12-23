const express = require('express');
const { protect } = require('../middleware/auth');
const { requireSuperAdmin } = require('../middleware/superAdmin');
const { overview, connectMeta, checkMeta, saveMetaAssets, disconnectMeta, metaFormCatalog, metaCampaigns, metaCampaignAds, metaForms, addMetaForms, updateMetaForms, removeMetaForms, syncMetaForms, metaLeads, deleteMetaLeads, fetchMetaNow, metaFetchStatus } = require('./controller');

// Super Admin only: the business's outside accounts (Meta now, WhatsApp later). Other systems never call these; they
// read what was fetched through this folder's own readers.
const router = express.Router();
router.use(protect, requireSuperAdmin);

router.get('/', overview);
router.post('/meta/connect', connectMeta);
router.post('/meta/check', checkMeta);
router.patch('/meta/assets', saveMetaAssets);
router.post('/meta/disconnect', disconnectMeta);

// The lead forms chosen from Meta, and their leads.
router.get('/meta/forms/catalog', metaFormCatalog);
router.get('/meta/campaigns', metaCampaigns);
router.get('/meta/campaigns/:id/ads', metaCampaignAds);
router.get('/meta/forms', metaForms);
router.post('/meta/forms/add', addMetaForms);
router.patch('/meta/forms', updateMetaForms);
router.post('/meta/forms/remove', removeMetaForms);
router.post('/meta/forms/sync', syncMetaForms);
router.get('/meta/leads', metaLeads);
router.post('/meta/leads/delete', deleteMetaLeads);
router.get('/meta/fetch', metaFetchStatus);
router.post('/meta/fetch', fetchMetaNow);

module.exports = router;
