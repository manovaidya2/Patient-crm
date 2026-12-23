const { asyncHandler } = require('../middleware/errorHandler');
const service = require('./service');
const library = require('./library');
const sync = require('./sync');

// Super Admin > Integrations. Every answer carries the Meta connection as a browser may see it (never the token).
// A failure that left the connection changed (a failed check) also carries it, so the page shows the new state.
const answer = (res, work) => work.then(
  (meta) => res.json({ success: true, meta }),
  (error) => {
    if (!error.statusCode) throw error;
    res.status(error.statusCode).json({ success: false, message: error.message, ...(error.meta ? { meta: error.meta } : {}) });
  }
);

// @route GET /api/integrations
const overview = asyncHandler(async (req, res) => {
  res.json({ success: true, ...(await service.overview()) });
});

// @route POST /api/integrations/meta/connect   { accessToken }   (also replaces the token)
const connectMeta = asyncHandler((req, res) => answer(res, service.connect(req.body?.accessToken, req.user).then((meta) => { sync.wake(); return meta; })));

// @route POST /api/integrations/meta/check
const checkMeta = asyncHandler((req, res) => answer(res, service.check(req.user).then((meta) => { sync.wake(); return meta; })));

// @route PATCH /api/integrations/meta/assets   { adAccounts: [id], pages: [id] }
const saveMetaAssets = asyncHandler((req, res) => answer(res, service.saveAssets(req.body || {}, req.user)));

// @route POST /api/integrations/meta/disconnect
const disconnectMeta = asyncHandler((req, res) => answer(res, service.disconnect(req.user)));

// ---- The lead forms added to the CRM, and their leads ----
// Answers with what the work returned; a refusal (wrong input, Meta said no) goes out with its own message.
const send = (res, work) => work.then(
  (data) => res.json({ success: true, ...data }),
  (error) => { if (!error.statusCode) throw error; res.status(error.statusCode).json({ success: false, message: error.message }); }
);

// @route GET /api/integrations/meta/forms/catalog?fresh=1   (the lead forms of the Pages at Meta now; read live, not saved)
const metaFormCatalog = asyncHandler((req, res) => send(res, library.catalog({ fresh: req.query.fresh === '1' })));

// @route GET /api/integrations/meta/campaigns?account=&after=&running=1&fresh=1   (one page of the ad account's campaigns now; read live, not saved)
const metaCampaigns = asyncHandler((req, res) => send(res, library.campaigns({ account: String(req.query.account || ''), after: String(req.query.after || ''), running: req.query.running === '1', fresh: req.query.fresh === '1' })));

// @route GET /api/integrations/meta/campaigns/:id/ads?fresh=1   (the ads of one campaign now; read when it is opened)
const metaCampaignAds = asyncHandler((req, res) => send(res, library.campaignAds({ campaign: String(req.params.id || ''), fresh: req.query.fresh === '1' })));

// @route GET /api/integrations/meta/forms   (the lead forms added to the CRM)
const metaForms = asyncHandler((req, res) => send(res, library.list()));

// @route POST /api/integrations/meta/forms/add   { forms: [id], purpose }   (leads come from now on; older ones by "sync")
const addMetaForms = asyncHandler((req, res) => send(res, library.add(req.body || {}, req.user).then(async (result) => ({ result, ...(await library.list()) }))));

// @route PATCH /api/integrations/meta/forms   { ids, purpose?, leadsOn? }
const updateMetaForms = asyncHandler((req, res) => send(res, library.update(req.body || {}, req.user)));

// @route POST /api/integrations/meta/forms/remove   { ids }
const removeMetaForms = asyncHandler((req, res) => send(res, library.remove(req.body || {}, req.user)));

// @route POST /api/integrations/meta/forms/sync   { ids, from, to }   (leads made between two days; it goes on by itself)
const syncMetaForms = asyncHandler((req, res) => send(res, library.syncRange(req.body || {}, req.user)));

// @route GET /api/integrations/meta/leads?purpose=&form=&q=&from=&to=&page=
const metaLeads = asyncHandler((req, res) => send(res, library.leads({ purpose: String(req.query.purpose || ''), form: String(req.query.form || ''), q: String(req.query.q || ''), from: String(req.query.from || ''), to: String(req.query.to || ''), page: req.query.page })));

// @route POST /api/integrations/meta/leads/delete   { ids: [id] }  or  { all: true, purpose?, form?, q?, from?, to? }
const deleteMetaLeads = asyncHandler((req, res) => send(res, library.removeLeads(req.body || {})));

// @route POST /api/integrations/meta/fetch   (fetch now: forms, then leads; it goes on by itself)
const fetchMetaNow = asyncHandler(async (req, res) => {
  if (!(await service.metaAccess())) return res.status(400).json({ success: false, message: 'Meta is not connected. Connect it on the Integrations page first.' });
  const before = await sync.status();
  if (!before.running) sync.kick({ byName: req.user?.name || '', all: true });
  res.json({ success: true, sync: await sync.status() });
});

// @route GET /api/integrations/meta/fetch
const metaFetchStatus = asyncHandler(async (req, res) => { res.json({ success: true, sync: await sync.status() }); });

module.exports = { overview, connectMeta, checkMeta, saveMetaAssets, disconnectMeta, metaFormCatalog, metaCampaigns, metaCampaignAds, metaForms, addMetaForms, updateMetaForms, removeMetaForms, syncMetaForms, metaLeads, deleteMetaLeads, fetchMetaNow, metaFetchStatus };
