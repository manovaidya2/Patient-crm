const mongoose = require('mongoose');

// What is kept from Meta. Only the lead forms the Super Admin adds on the Integrations pages are stored: the list of
// every form of a Page is read live when forms are being chosen and is never saved. An added form brings its leads; a
// form that is switched off or removed brings none. Each row is found by Meta's own id (metaId). A later fetch updates
// only what Meta owns; what is set here (purpose, leads on or off) is never overwritten.

// What a lead form is for: decides which system sees its leads.
const PURPOSES = ['sales', 'hiring', 'other'];
const purpose = { type: String, enum: PURPOSES, required: true };
const statusFields = { status: { type: String, default: '' }, effectiveStatus: { type: String, default: '' } };

// Campaigns and ads: rows saved by the first version of this page (ads picked one by one). Leads now come by lead
// form, so nothing reads or writes these two today; they are kept for their data and for the Marketing reports to come.
// A campaign that was added whole: ads made in it later are added by themselves, with its purpose.
const campaignSchema = new mongoose.Schema({
  metaId: { type: String, required: true, unique: true },
  accountId: { type: String, default: '' },
  name: { type: String, default: '' },
  objective: { type: String, default: '' },
  ...statusFields,
  purpose,
  followNew: { type: Boolean, default: true },
  addedAt: { type: Date, default: null },
  addedByName: { type: String, default: '' },
  syncedAt: { type: Date, default: null },
}, { timestamps: true, collection: 'meta_campaigns' });

// An ad added to the CRM.
const adSchema = new mongoose.Schema({
  metaId: { type: String, required: true, unique: true },
  accountId: { type: String, default: '' },
  name: { type: String, default: '' },
  ...statusFields,
  campaignId: { type: String, default: '', index: true },
  campaignName: { type: String, default: '' },
  objective: { type: String, default: '' },
  adSetId: { type: String, default: '' },
  adSetName: { type: String, default: '' },
  pageId: { type: String, default: '' },
  creative: {
    title: { type: String, default: '' },
    body: { type: String, default: '' },
    thumbnailUrl: { type: String, default: '' },
    cta: { type: String, default: '' },
    link: { type: String, default: '' },
  },
  // The lead form this ad opens ('' = it has none, so it brings no leads).
  formId: { type: String, default: '' },
  previewLink: { type: String, default: '' },
  createdTime: { type: Date, default: null },
  purpose,
  // Leads of this ad are fetched while this is on.
  leadsOn: { type: Boolean, default: true },
  // Only leads made after this moment are brought (null = also the past leads Meta still has).
  leadsFrom: { type: Date, default: null },
  // The newest lead read so far, and when Meta was last asked.
  leadsThrough: { type: Date, default: null },
  leadsReadAt: { type: Date, default: null },
  leadsNote: { type: String, default: '' }, // why the last read failed ('' = it worked)
  // Removed from the CRM: not listed, brings no leads. Its leads already here stay. Adding it again clears this.
  removed: { type: Boolean, default: false },
  removedAt: { type: Date, default: null },
  removedByName: { type: String, default: '' },
  // Meta no longer has this ad (deleted there).
  gone: { type: Boolean, default: false },
  // How it came: picked by hand, or by itself because its campaign was added whole.
  addedBy: { type: String, enum: ['hand', 'campaign'], default: 'hand' },
  addedAt: { type: Date, default: null },
  addedByName: { type: String, default: '' },
  updatedByName: { type: String, default: '' },
  syncedAt: { type: Date, default: null },
}, { timestamps: true, collection: 'meta_ads' });

// A lead form of a Page. `added` = it was added to the CRM by a person (a row without it was saved by the first
// version only for the form's name).
const leadFormSchema = new mongoose.Schema({
  metaId: { type: String, required: true, unique: true },
  name: { type: String, default: '' },
  status: { type: String, default: '' }, // Meta's: ACTIVE, ARCHIVED ...
  pageId: { type: String, default: '' },
  pageName: { type: String, default: '' },
  leadsCount: { type: Number, default: 0 }, // every lead the form ever got, as Meta counts
  createdTime: { type: Date, default: null },
  added: { type: Boolean, default: false },
  purpose: { type: String, enum: PURPOSES, default: 'other' },
  // Leads of this form are fetched while this is on.
  leadsOn: { type: Boolean, default: true },
  // The timed fetch brings only leads made after this moment: when the form was added, or its leads resumed.
  // Older leads come only with "Sync leads".
  leadsFrom: { type: Date, default: null },
  // The newest lead read so far, and when Meta was last asked.
  leadsThrough: { type: Date, default: null },
  leadsReadAt: { type: Date, default: null },
  leadsNote: { type: String, default: '' }, // why the last read failed ('' = it worked)
  // Leads of the newest second that a person deleted: the timed fetch asks for that second again and must not bring
  // them back. Emptied when a newer lead comes.
  skipLeads: { type: [String], default: [] },
  // Removed from the CRM: not listed, brings no leads. Its leads already here stay. Adding it again clears this.
  removed: { type: Boolean, default: false },
  removedAt: { type: Date, default: null },
  removedByName: { type: String, default: '' },
  // Meta no longer has this form (deleted there).
  gone: { type: Boolean, default: false },
  addedAt: { type: Date, default: null },
  addedByName: { type: String, default: '' },
  updatedByName: { type: String, default: '' },
  questions: { type: [{ _id: false, key: { type: String, default: '' }, label: { type: String, default: '' }, type: { type: String, default: '' } }], default: [] },
  syncedAt: { type: Date, default: null },
}, { timestamps: true, collection: 'meta_lead_forms' });

const leadSchema = new mongoose.Schema({
  metaId: { type: String, required: true, unique: true },
  // Where the lead came from, as Meta says.
  adId: { type: String, default: '', index: true },
  adName: { type: String, default: '' },
  adSetId: { type: String, default: '' },
  adSetName: { type: String, default: '' },
  campaignId: { type: String, default: '' },
  campaignName: { type: String, default: '' },
  formId: { type: String, default: '', index: true },
  pageId: { type: String, default: '' },
  platform: { type: String, default: '' }, // 'fb' or 'ig'
  isOrganic: { type: Boolean, default: false }, // it came without an ad (the form was opened from the Page itself)
  createdTime: { type: Date, default: null, index: true },
  // Picked out of the answers for lists and search; the answers themselves are in `fields`.
  name: { type: String, default: '' },
  phone: { type: String, default: '' },
  email: { type: String, default: '' },
  city: { type: String, default: '' },
  fields: { type: [{ _id: false, name: { type: String, default: '' }, values: { type: [String], default: [] } }], default: [] },
  fetchedAt: { type: Date, default: null },
}, { timestamps: true, collection: 'meta_leads' });

// One fetch from Meta: what was asked, by whom, and what came.
const syncRunSchema = new mongoose.Schema({
  provider: { type: String, default: 'meta' },
  what: { type: String, enum: ['forms', 'leads', 'range', 'ads'], required: true }, // 'ads': runs of the first version
  byName: { type: String, default: 'System' },
  startedAt: { type: Date, required: true, index: true },
  finishedAt: { type: Date, default: null },
  ok: { type: Boolean, default: false },
  counts: { type: mongoose.Schema.Types.Mixed, default: {} },
  notes: { type: [String], default: [] },
  error: { type: String, default: '' },
}, { collection: 'integration_sync_runs' });

const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);

module.exports = {
  PURPOSES,
  MetaCampaign: model('MetaCampaign', campaignSchema),
  MetaAd: model('MetaAd', adSchema),
  MetaLeadForm: model('MetaLeadForm', leadFormSchema),
  MetaLead: model('MetaLead', leadSchema),
  IntegrationSyncRun: model('IntegrationSyncRun', syncRunSchema),
};
