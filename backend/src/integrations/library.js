const { PURPOSES, MetaLeadForm, MetaLead } = require('./models/meta');
const { metaAccess, statusOf, fail } = require('./service');
const { MetaError, plain, onlyThis } = require('./meta/graph');
const { readPageForms, pageReader } = require('./meta/leads');
const { readCampaignPage, readCampaignAds } = require('./meta/ads');
const sync = require('./sync');

// The lead forms added to the CRM and their leads: choosing forms from the Pages of the Meta account, setting what
// each is for, switching its leads on or off, removing it, and listing the leads with the form and ad each came from.
// Also the whole of the ad account to look at, read live and never saved: the campaigns come a page at a time, and the
// ads of a campaign only when it is opened, so the page never waits for the whole account.
const CATALOG_TTL_MS = 5 * 60 * 1000;
const LEADS_PER_PAGE = 50;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const nameOf = (user) => String(user?.name || '').trim().slice(0, 120);
const idList = (value, max = 500) => (Array.isArray(value) && value.length <= max && value.every((id) => typeof id === 'string' && /^[\w-]{1,60}$/.test(id)) ? [...new Set(value)] : null);
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const atMeta = async (read) => { try { return await read(); } catch (error) { if (error instanceof MetaError) throw fail(statusOf(error), plain(error)); throw error; } };
const needAccess = async () => { const access = await metaAccess(); if (!access) throw fail(400, 'Meta is not connected. Connect it on the Integrations page first.'); return access; };
const added = { added: true, removed: { $ne: true } };

// ---- Choosing: the lead forms of the Pages as they are at Meta now (read live, kept a few minutes in memory, never saved) ----
const catalogCache = new Map(); // Page id -> { at, forms, cut }
const adsCache = new Map(); // 'page|account|running|cursor' or 'ads|campaign' -> { at, data }
const clearCatalog = () => { catalogCache.clear(); adsCache.clear(); };

// The forms of every ticked Page. A Page that Meta refuses is listed with the reason, and the other Pages still show.
const readPages = async (access, { fresh = false, now = new Date() } = {}) => {
  const ask = pageReader(access.token);
  const pages = [];
  for (const page of access.pages) {
    let cached = catalogCache.get(page.id);
    let error = '';
    if (fresh || !cached || now.getTime() - cached.at.getTime() > CATALOG_TTL_MS) {
      try {
        cached = { at: now, ...(await ask(page.id, (token) => readPageForms(page.id, token))) };
        catalogCache.set(page.id, cached);
      } catch (refused) {
        if (!onlyThis(refused)) throw refused;
        cached = null; error = plain(refused);
      }
    }
    pages.push({ id: page.id, name: page.name || '', forms: cached?.forms || [], cut: Boolean(cached?.cut), readAt: cached?.at || null, error });
  }
  return pages;
};

const catalog = async ({ fresh = false } = {}, now = new Date()) => {
  const access = await needAccess();
  const pages = await atMeta(() => readPages(access, { fresh, now }));
  const here = await MetaLeadForm.find({ metaId: { $in: pages.flatMap((page) => page.forms.map((form) => form.metaId)) }, ...added }).select('metaId purpose').lean();
  const hereById = new Map(here.map((form) => [form.metaId, form]));
  return {
    pages: pages.map((page) => ({
      id: page.id, name: page.name, error: page.error, cut: page.cut, readAt: page.readAt,
      forms: page.forms.map((form) => ({
        id: form.metaId, name: form.name, status: form.status, leads: form.leadsCount, createdAt: form.createdTime,
        added: hereById.has(form.metaId), purpose: hereById.get(form.metaId)?.purpose || '',
      })),
    })),
  };
};

// How an ad brings people in, read from its button: a Meta lead form, WhatsApp, a call, a message, or a website.
const adKind = (ad) => {
  if (ad.formId) return 'form';
  const cta = String(ad.creative?.cta || '').toUpperCase();
  if (cta.includes('WHATSAPP')) return 'whatsapp';
  if (cta.includes('CALL')) return 'call';
  if (cta.includes('MESSAGE')) return 'message';
  return ad.creative?.link ? 'website' : '';
};

const cached = async (key, fresh, now, read) => {
  let hit = adsCache.get(key);
  if (fresh || !hit || now.getTime() - hit.at.getTime() > CATALOG_TTL_MS) { hit = { at: now, data: await atMeta(read) }; adsCache.set(key, hit); }
  return hit;
};

// One page of the campaigns of an ad account, as they are at Meta now. Only to look at: nothing is saved.
// `after` = the cursor the page before gave; `running` = only running campaigns; `next` = '' on the last page.
const campaigns = async ({ account = '', after = '', running = false, fresh = false } = {}, now = new Date()) => {
  const access = await needAccess();
  const accounts = access.adAccounts;
  if (!accounts.length) return { accounts: [], account: '', campaigns: [], next: '', readAt: null };
  if (after && !/^[\w=+/.-]{1,400}$/.test(after)) throw fail(400, 'That page of campaigns could not be found. Read the list again.');
  const chosen = accounts.find((row) => row.id === account) || accounts[0];
  // "Read again" on the first page forgets everything that was read of the account.
  if (fresh && !after) adsCache.clear();
  const hit = await cached(`page|${chosen.id}|${running ? 1 : 0}|${after}`, fresh, now, () => readCampaignPage(chosen.id, access.token, { after, running }));
  const ids = hit.data.campaigns.map((campaign) => campaign.metaId);
  const grouped = ids.length ? await MetaLead.aggregate([{ $match: { campaignId: { $in: ids } } }, { $group: { _id: '$campaignId', n: { $sum: 1 } } }]) : [];
  const leadsOf = new Map(grouped.map((row) => [row._id, row.n]));
  return {
    accounts, account: chosen.id, readAt: hit.at, next: hit.data.next,
    campaigns: hit.data.campaigns.map((campaign) => ({ id: campaign.metaId, name: campaign.name, objective: campaign.objective, status: campaign.effectiveStatus || campaign.status, leads: leadsOf.get(campaign.metaId) || 0 })),
  };
};

// The ads of one campaign, read when the campaign is opened. Each ad says how it brings people in, the lead form it
// opens (and whether that form is added), and its leads in the CRM.
const campaignAds = async ({ campaign = '', fresh = false } = {}, now = new Date()) => {
  if (!/^[\w-]{1,60}$/.test(String(campaign))) throw fail(400, 'Unknown campaign.');
  const access = await needAccess();
  const hit = await cached(`ads|${campaign}`, fresh, now, () => readCampaignAds(campaign, access.token));
  // Only a campaign of a ticked ad account is shown.
  const allowed = new Set(access.adAccounts.map((row) => row.id));
  const ads = hit.data.ads.filter((ad) => !ad.accountId || allowed.has(ad.accountId));
  const [forms, grouped] = await Promise.all([
    MetaLeadForm.find({ metaId: { $in: [...new Set(ads.map((ad) => ad.formId).filter(Boolean))] } }).select('metaId name added removed').lean(),
    ads.length ? MetaLead.aggregate([{ $match: { adId: { $in: ads.map((ad) => ad.metaId) } } }, { $group: { _id: '$adId', n: { $sum: 1 } } }]) : [],
  ]);
  const formById = new Map(forms.map((form) => [form.metaId, form]));
  // The name of a form that is not in the CRM, when the Pages' forms were read a moment ago.
  const liveNames = new Map(); catalogCache.forEach((page) => page.forms.forEach((form) => liveNames.set(form.metaId, form.name)));
  const leadsOf = new Map(grouped.map((row) => [row._id, row.n]));
  return {
    campaign: String(campaign), cut: hit.data.cut, readAt: hit.at,
    ads: ads.map((ad) => ({
      id: ad.metaId, accountId: ad.accountId, name: ad.name, adSetName: ad.adSetName, status: ad.effectiveStatus || ad.status, thumbnailUrl: ad.creative.thumbnailUrl,
      text: (ad.creative.title || ad.creative.body).slice(0, 140), kind: adKind(ad),
      formId: ad.formId, formName: formById.get(ad.formId)?.name || liveNames.get(ad.formId) || '', formAdded: Boolean(formById.get(ad.formId)?.added && !formById.get(ad.formId)?.removed),
      leads: leadsOf.get(ad.metaId) || 0,
    })),
  };
};

// ---- Adding ----
// Writes one form as added. A form that was removed before comes back; its old leads were never deleted.
const saveAdded = async (form, page, { purpose, by, now }) => {
  const existing = await MetaLeadForm.findOne({ metaId: form.metaId });
  const metaFields = { name: form.name, status: form.status, pageId: page.id, pageName: page.name, leadsCount: form.leadsCount, createdTime: form.createdTime, gone: false, syncedAt: now };
  if (existing && existing.added && !existing.removed) {
    // Already here: only what it is for changes. Its leads go on as they were.
    existing.set({ ...metaFields, purpose, updatedByName: by });
    await existing.save();
    return 'kept';
  }
  const fields = { ...metaFields, added: true, purpose, leadsOn: true, leadsFrom: now, leadsThrough: null, leadsReadAt: null, leadsNote: '', removed: false, removedAt: null, removedByName: '', addedAt: now, addedByName: by, updatedByName: by };
  if (existing) { existing.set(fields); await existing.save(); } else await MetaLeadForm.create({ metaId: form.metaId, ...fields });
  return 'new';
};

// Add lead forms. An added form brings the leads made from that moment on, by itself. Leads made before come only
// when a person asks for them with "Sync leads" (asked 2026-12-23: nothing of the past is synced automatically).
const add = async ({ forms, purpose } = {}, user, now = new Date()) => {
  const ids = idList(forms ?? []);
  if (!ids || !ids.length) throw fail(400, 'Choose at least one lead form to add.');
  if (!PURPOSES.includes(purpose)) throw fail(400, 'Choose what these forms are for: Sales, Hiring or Other.');
  const access = await needAccess();
  // A form is added only when one of the ticked Pages has it now.
  const find = (pages) => { const map = new Map(); pages.forEach((page) => page.forms.forEach((form) => map.set(form.metaId, { form, page }))); return map; };
  let known = find(await atMeta(() => readPages(access, { now })));
  if (ids.some((id) => !known.has(id))) known = find(await atMeta(() => readPages(access, { fresh: true, now })));
  const by = nameOf(user); const result = { new: 0, kept: 0, skipped: [] };
  for (const id of ids) {
    const hit = known.get(id);
    if (!hit) continue;
    result[await saveAdded(hit.form, hit.page, { purpose, by, now })] += 1;
  }
  const lost = ids.filter((id) => !known.has(id)).length;
  if (lost) result.skipped.push(`${lost} form${lost === 1 ? '' : 's'} could not be found on the Pages at Meta any more.`);
  // The timed fetch brings their new leads from the next minute on.
  if (result.new > 0) sync.kick({ byName: by });
  return result;
};

// ---- The added forms ----
const formView = (form, stats, ticked) => ({
  id: form.metaId, name: form.name, status: form.status, gone: Boolean(form.gone),
  pageId: form.pageId, pageName: form.pageName || '', pageOff: Boolean(ticked) && !ticked.has(form.pageId),
  purpose: form.purpose, leadsOn: Boolean(form.leadsOn), leadsFrom: form.leadsFrom || null, leadsReadAt: form.leadsReadAt || null, leadsNote: form.leadsNote || '',
  leads: stats.get(form.metaId)?.n || 0, lastLeadAt: stats.get(form.metaId)?.last || null, leadsAtMeta: form.leadsCount || 0,
  addedAt: form.addedAt || null, addedByName: form.addedByName || '',
});

const list = async () => {
  const forms = await MetaLeadForm.find(added).sort({ pageName: 1, name: 1 }).lean();
  const ids = forms.map((form) => form.metaId);
  const [grouped, status, removedCount, allLeads, access] = await Promise.all([
    ids.length ? MetaLead.aggregate([{ $match: { formId: { $in: ids } } }, { $group: { _id: '$formId', n: { $sum: 1 }, last: { $max: '$createdTime' } } }]) : [],
    sync.status(),
    MetaLeadForm.countDocuments({ added: true, removed: true }),
    MetaLead.countDocuments({}),
    metaAccess(),
  ]);
  const stats = new Map(grouped.map((row) => [row._id, row]));
  const rows = forms.map((form) => formView(form, stats, access ? new Set(access.pages.map((page) => page.id)) : null));
  const count = (test) => rows.filter(test).length;
  return {
    forms: rows,
    counts: { all: rows.length, sales: count((form) => form.purpose === 'sales'), hiring: count((form) => form.purpose === 'hiring'), other: count((form) => form.purpose === 'other'), leadsOff: count((form) => !form.leadsOn), removed: removedCount, leads: allLeads },
    connected: Boolean(access),
    sync: status,
  };
};

// Change what the forms are for, or switch their leads on or off. Switched on again, a form brings leads from that
// moment: the leads made while it was off come only when they are asked for with "Sync leads".
const update = async ({ ids, purpose, leadsOn } = {}, user, now = new Date()) => {
  const formIds = idList(ids ?? []);
  if (!formIds || !formIds.length) throw fail(400, 'Choose at least one lead form.');
  if (purpose === undefined && leadsOn === undefined) throw fail(400, 'Nothing to change.');
  if (purpose !== undefined && !PURPOSES.includes(purpose)) throw fail(400, 'Choose what these forms are for: Sales, Hiring or Other.');
  if (leadsOn !== undefined && typeof leadsOn !== 'boolean') throw fail(400, 'Send leads on or off.');
  const by = nameOf(user); const base = { metaId: { $in: formIds }, ...added };
  if (purpose !== undefined) await MetaLeadForm.updateMany(base, { $set: { purpose, updatedByName: by } });
  if (leadsOn === false) await MetaLeadForm.updateMany({ ...base, leadsOn: true }, { $set: { leadsOn: false, updatedByName: by } });
  if (leadsOn === true) {
    const turned = await MetaLeadForm.updateMany({ ...base, leadsOn: { $ne: true } }, { $set: { leadsOn: true, leadsFrom: now, leadsReadAt: null, leadsNote: '', updatedByName: by } });
    if (turned.modifiedCount) sync.kick({ byName: by });
  }
  return list();
};

// "Sync leads": bring the leads of the chosen forms that were made between two days (Indian time), whatever came
// before. A lead already here is never written twice. It goes on by itself; the page shows what it brought.
const syncRange = async ({ ids, from, to } = {}, user, now = new Date()) => {
  const formIds = idList(ids ?? []);
  if (!formIds || !formIds.length) throw fail(400, 'Choose at least one lead form.');
  const start = dayStart(from);
  if (!start) throw fail(400, 'Choose the day to sync from.');
  if (to && !dayStart(to)) throw fail(400, 'Choose the day to sync to, or leave it empty for today.');
  if (start > now) throw fail(400, 'The "From" day cannot be after today.');
  const end = to ? new Date(dayStart(to).getTime() + 24 * 60 * 60 * 1000) : new Date(now.getTime() + 60 * 1000);
  if (end <= start) throw fail(400, 'The "To" day cannot be before the "From" day.');
  await needAccess();
  const forms = await MetaLeadForm.find({ metaId: { $in: formIds }, ...added }).select('metaId leadsOn').lean();
  if (!forms.length) throw fail(404, 'Lead form not found.');
  const on = forms.filter((form) => form.leadsOn).map((form) => form.metaId);
  if (!on.length) throw fail(400, forms.length === 1 ? 'Leads of this form are paused. Resume them first, then sync.' : 'Leads of these forms are paused. Resume them first, then sync.');
  if (sync.busy()) throw fail(409, 'A fetch from Meta is going on right now. Try again in a minute.');
  sync.run('range', { byName: nameOf(user), range: { forms: on, from: start, to: end }, now }).catch((error) => console.error('Meta sync failed:', error.message));
  return list();
};

// Remove forms from the CRM: they leave the list and bring no more leads. The leads already here stay.
const remove = async ({ ids } = {}, user, now = new Date()) => {
  const formIds = idList(ids ?? []);
  if (!formIds || !formIds.length) throw fail(400, 'Choose at least one lead form.');
  await MetaLeadForm.updateMany({ metaId: { $in: formIds }, ...added }, { $set: { removed: true, leadsOn: false, removedAt: now, removedByName: nameOf(user), updatedByName: nameOf(user) } });
  return list();
};

// ---- Leads ----
// A day "2026-12-23" in Indian time, as the moment it starts.
const dayStart = (day) => (/^\d{4}-\d{2}-\d{2}$/.test(String(day || '')) ? new Date(new Date(`${day}T00:00:00.000Z`).getTime() - IST_OFFSET_MS) : null);

// The leads a set of filters names (what they are for, the form, the days, a search).
const leadFilter = async ({ purpose = '', form = '', q = '', from = '', to = '' } = {}) => {
  const filter = {};
  if (purpose) {
    if (!PURPOSES.includes(purpose)) throw fail(400, 'Unknown purpose.');
    filter.formId = { $in: await MetaLeadForm.distinct('metaId', { added: true, purpose }) };
  }
  if (form) { if (!/^[\w-]{1,60}$/.test(String(form))) throw fail(400, 'Unknown lead form.'); filter.formId = filter.formId ? { $in: filter.formId.$in.filter((id) => id === form) } : String(form); }
  const start = dayStart(from); const end = dayStart(to);
  if (start || end) filter.createdTime = { ...(start ? { $gte: start } : {}), ...(end ? { $lt: new Date(end.getTime() + 24 * 60 * 60 * 1000) } : {}) };
  const term = String(q || '').trim().slice(0, 60);
  if (term) { const rx = new RegExp(escapeRegex(term), 'i'); filter.$or = [{ name: rx }, { phone: rx }, { city: rx }, { email: rx }]; }
  return filter;
};

const leads = async ({ page = 1, ...filters } = {}) => {
  const filter = await leadFilter(filters);
  const total = await MetaLead.countDocuments(filter);
  const pages = Math.max(1, Math.ceil(total / LEADS_PER_PAGE));
  const current = Math.min(Math.max(1, Number.parseInt(page, 10) || 1), pages);
  const rows = await MetaLead.find(filter).sort({ createdTime: -1, _id: -1 }).skip((current - 1) * LEADS_PER_PAGE).limit(LEADS_PER_PAGE).lean();
  const forms = await MetaLeadForm.find({ added: true }).select('metaId name pageName purpose removed').sort({ name: 1 }).lean();
  const formById = new Map(forms.map((row) => [row.metaId, row]));
  return {
    total, page: current, pages, perPage: LEADS_PER_PAGE,
    leads: rows.map((row) => ({
      id: row.metaId, at: row.createdTime, name: row.name, phone: row.phone, email: row.email, city: row.city,
      formId: row.formId, formName: formById.get(row.formId)?.name || '', pageName: formById.get(row.formId)?.pageName || '',
      adId: row.adId, adName: row.adName, adSetName: row.adSetName, campaignName: row.campaignName, organic: Boolean(row.isOrganic), platform: row.platform,
      purpose: formById.get(row.formId)?.purpose || '', formRemoved: Boolean(formById.get(row.formId)?.removed),
      fields: row.fields || [],
    })),
    forms: forms.map((row) => ({ id: row.metaId, name: row.name, pageName: row.pageName || '', removed: Boolean(row.removed) })),
  };
};

// Delete leads from the CRM, to free space (asked 2026-12-23). `ids` = these leads; or `all: true` with the filters
// of the list = every lead that matches them. Nothing changes at Meta. The timed fetch never brings a deleted lead
// back; "Sync leads" for its days does, while Meta still has it.
const removeLeads = async ({ ids, all, ...filters } = {}) => {
  let filter;
  if (all === true) filter = await leadFilter(filters);
  else {
    const leadIds = idList(ids ?? []);
    if (!leadIds || !leadIds.length) throw fail(400, 'Choose at least one lead to delete.');
    filter = { metaId: { $in: leadIds } };
  }
  // The timed fetch asks again for the newest second of each form (so a lead of that second is never missed): a
  // deleted lead of that second is remembered on its form, or it would come back with the next fetch.
  const forms = await MetaLeadForm.find({ added: true, leadsThrough: { $ne: null } }).select('metaId leadsThrough').lean();
  for (const form of forms) {
    const edge = await MetaLead.find({ $and: [filter, { formId: form.metaId, createdTime: { $gte: new Date(new Date(form.leadsThrough).getTime() - 1000) } }] }).select('metaId').lean();
    if (edge.length) await MetaLeadForm.updateOne({ metaId: form.metaId }, { $addToSet: { skipLeads: { $each: edge.map((lead) => lead.metaId) } } });
  }
  const done = await MetaLead.deleteMany(filter);
  return { deleted: done.deletedCount || 0 };
};

module.exports = { catalog, campaigns, campaignAds, adKind, add, list, update, remove, syncRange, leads, removeLeads, clearCatalog, dayStart, PURPOSES };
