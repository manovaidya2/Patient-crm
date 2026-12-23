const { graphAll, onlyThis } = require('./graph');

// Reads the lead forms of a Page, and the leads of a lead form, from Meta. Read only.
const LEAD_FIELDS = 'id,created_time,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,form_id,field_data,platform,is_organic';
const FORM_FIELDS = 'id,name,status,leads_count,created_time';
const FORM_PAGES = 10; // up to 1,000 lead forms of one Page
const NEW_LEAD_PAGES = 50; // up to 5,000 new leads of one form in one read; the rest come at the next read
const PAST_LEAD_PAGES = 300; // the first read of a form that also brings its past leads: up to 30,000

const text = (value, max = 300) => String(value ?? '').trim().slice(0, max);
const dateOf = (value) => { const d = value ? new Date(value) : null; return d && !Number.isNaN(d.getTime()) ? d : null; };

// The answer whose field name matches, e.g. "full_name", "phone_number", "city".
const answer = (fields, pattern) => { const hit = fields.find((field) => pattern.test(field.name)); return hit ? text(hit.values.join(', ')) : ''; };

const leadOf = (row) => {
  const fields = (Array.isArray(row.field_data) ? row.field_data : []).slice(0, 60).map((field) => ({
    name: text(field?.name, 120),
    values: (Array.isArray(field?.values) ? field.values : []).slice(0, 20).map((value) => text(value, 1000)),
  })).filter((field) => field.name);
  const first = answer(fields, /^first_?name$/i); const last = answer(fields, /^last_?name$/i);
  return {
    metaId: text(row.id, 60),
    // The ad the lead came from, as Meta says. A lead that came without an ad (the form was opened from the Page
    // itself) has none and is marked organic.
    adId: text(row.ad_id, 60),
    adName: text(row.ad_name),
    adSetId: text(row.adset_id, 60),
    adSetName: text(row.adset_name),
    campaignId: text(row.campaign_id, 60),
    campaignName: text(row.campaign_name),
    formId: text(row.form_id, 60),
    platform: text(row.platform, 20),
    isOrganic: row.is_organic === true,
    createdTime: dateOf(row.created_time),
    name: answer(fields, /^full_?name$|^name$/i) || [first, last].filter(Boolean).join(' '),
    phone: answer(fields, /phone|mobile|whatsapp/i),
    email: answer(fields, /e-?mail/i),
    city: answer(fields, /city/i),
    fields,
  };
};

// The leads of one lead form. `after` = only leads made after this moment (else every lead Meta still has);
// `before` = only leads made before this moment. Meta counts in whole seconds, so the caller still checks the exact
// moments of what comes back.
const readLeads = async (formId, token, { after = null, before = null } = {}) => {
  const seconds = (moment) => Math.floor(new Date(moment).getTime() / 1000);
  const path = `${encodeURIComponent(formId)}/leads`;
  const filters = [];
  if (after) filters.push({ field: 'time_created', operator: 'GREATER_THAN', value: seconds(after) });
  if (before) filters.push({ field: 'time_created', operator: 'LESS_THAN', value: seconds(before) + 1 });
  const ask = (list, pages) => graphAll(path, { fields: LEAD_FIELDS, ...(list.length ? { filtering: JSON.stringify(list) } : {}) }, token, pages);
  let rows;
  if (!before) rows = await ask(filters, after ? NEW_LEAD_PAGES : PAST_LEAD_PAGES);
  else {
    // If Meta does not take the "before" filter, the leads after the first moment are read and the caller keeps
    // the ones in between.
    try { rows = await ask(filters, PAST_LEAD_PAGES); } catch (error) {
      if (!onlyThis(error)) throw error;
      rows = await ask(filters.slice(0, after ? 1 : 0), PAST_LEAD_PAGES);
    }
  }
  const leads = rows.map(leadOf).filter((lead) => lead.metaId);
  // A lead Meta did not stamp with its form still belongs to the form it was read from.
  leads.forEach((lead) => { if (!lead.formId) lead.formId = String(formId); });
  return { leads, cut: Boolean(rows.cut) };
};

const formOf = (row) => ({
  metaId: text(row.id, 60),
  name: text(row.name),
  status: text(row.status, 40),
  leadsCount: Math.max(0, Number(row.leads_count) || 0), // every lead the form ever got, as Meta counts
  createdTime: dateOf(row.created_time),
});

// Every lead form of one Page as it is at Meta now (running and archived).
const readPageForms = async (pageId, token) => {
  const rows = await graphAll(`${encodeURIComponent(pageId)}/leadgen_forms`, { fields: FORM_FIELDS }, token, FORM_PAGES);
  return { forms: rows.map(formOf).filter((form) => form.metaId), cut: Boolean(rows.cut) };
};

// The Pages' own tokens, by Page id. They are used for the read and never saved.
const readPageTokens = async (token) => {
  const rows = await graphAll('me/accounts', { fields: 'id,access_token' }, token);
  return new Map(rows.filter((row) => row?.id && row.access_token).map((row) => [String(row.id), String(row.access_token)]));
};

// For reads that belong to a Page (its lead forms, their leads). Meta names the Page's own token for these, so that is
// asked first; when Meta gives no token for the Page, or refuses it, the main token is tried. One reader is made per
// piece of work, so the Pages' tokens are asked for once.
const pageReader = (mainToken) => {
  let tokens = null;
  return async (pageId, read) => {
    if (!tokens) {
      try { tokens = await readPageTokens(mainToken); } catch (error) { if (!onlyThis(error)) throw error; tokens = new Map(); }
    }
    const own = tokens.get(String(pageId || ''));
    if (!own) return read(mainToken);
    try { return await read(own); } catch (error) {
      if (!onlyThis(error)) throw error;
      // What the Page's token was refused is what the person reads, unless the main token gets through.
      try { return await read(mainToken); } catch (second) { if (!onlyThis(second)) throw second; throw error; }
    }
  };
};

module.exports = { readLeads, readPageForms, readPageTokens, pageReader, leadOf, formOf };
