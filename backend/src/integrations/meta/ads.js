const { graphGet, graphAll, onlyThis } = require('./graph');

// Reads campaigns and ads from Meta and puts them in the CRM's own shape. Read only.
// Leads come by lead form (see leads.js); the campaigns and ads are read to be looked at on the Integrations page,
// and for the Marketing reports to come (budgets and spend).
const CAMPAIGN_FIELDS = 'id,name,objective,status,effective_status';
const AD_FIELDS = 'id,account_id,name,status,effective_status,created_time,preview_shareable_link,campaign_id,campaign{id,name,objective},adset_id,adset{id,name},creative{id,title,body,thumbnail_url,call_to_action_type,object_story_spec,asset_feed_spec,object_story_id,effective_object_story_id}';
const CAMPAIGNS_PER_PAGE = 50;
const IDS_PER_CALL = 50;

const text = (value, max = 300) => String(value ?? '').trim().slice(0, max);
const dateOf = (value) => { const d = value ? new Date(value) : null; return d && !Number.isNaN(d.getTime()) ? d : null; };

// The first value found under a key, anywhere inside a creative (Meta puts the lead form in several places, by the
// kind of ad: link_data, video_data, template_data, asset_feed_spec ...).
const deepFind = (node, key, depth = 0) => {
  if (!node || typeof node !== 'object' || depth > 8) return '';
  if (!Array.isArray(node) && node[key] !== undefined && node[key] !== null && typeof node[key] !== 'object') return String(node[key]);
  for (const value of Object.values(node)) {
    const found = deepFind(value, key, depth + 1);
    if (found) return found;
  }
  return '';
};

const campaignOf = (row, accountId = '') => ({
  metaId: text(row.id, 60),
  accountId: text(accountId, 60),
  name: text(row.name),
  objective: text(row.objective, 60),
  status: text(row.status, 40),
  effectiveStatus: text(row.effective_status, 40),
});

const adOf = (row, accountId = '') => {
  const creative = row.creative || {};
  const story = creative.object_story_spec || {};
  const data = story.link_data || story.video_data || story.template_data || story.photo_data || {};
  return {
    metaId: text(row.id, 60),
    accountId: text(accountId, 60),
    name: text(row.name),
    status: text(row.status, 40),
    effectiveStatus: text(row.effective_status, 40),
    campaignId: text(row.campaign_id || row.campaign?.id, 60),
    campaignName: text(row.campaign?.name),
    objective: text(row.campaign?.objective, 60),
    adSetId: text(row.adset_id || row.adset?.id, 60),
    adSetName: text(row.adset?.name),
    // The Page the ad runs on. An ad made from a post that was already on the Page names it only in the post's id
    // ("<page id>_<post id>").
    pageId: text(story.page_id || String(creative.effective_object_story_id || creative.object_story_id || '').split('_')[0], 60),
    creative: {
      title: text(creative.title || data.name || data.title),
      body: text(creative.body || data.message, 1000),
      thumbnailUrl: text(creative.thumbnail_url || data.picture || data.image_url, 1000),
      cta: text(creative.call_to_action_type || data.call_to_action?.type, 60),
      link: text(data.link || data.call_to_action?.value?.link, 1000),
    },
    formId: text(deepFind(creative, 'lead_gen_form_id'), 60),
    previewLink: text(row.preview_shareable_link, 500),
    createdTime: dateOf(row.created_time),
  };
};

// One page of the campaigns of an ad account, as they are at Meta now. `after` = the cursor the page before gave
// ('' = the first page); `running` = only campaigns that are running. `next` is '' on the last page.
const readCampaignPage = async (accountId, token, { after = '', running = false, limit = CAMPAIGNS_PER_PAGE } = {}) => {
  const body = await graphGet(`${encodeURIComponent(accountId)}/campaigns`, { fields: CAMPAIGN_FIELDS, limit, after, ...(running ? { effective_status: JSON.stringify(['ACTIVE']) } : {}) }, token);
  const cursor = body.paging?.cursors?.after;
  return {
    campaigns: (Array.isArray(body.data) ? body.data : []).map((row) => campaignOf(row, accountId)).filter((campaign) => campaign.metaId),
    next: body.paging?.next && cursor && cursor !== after ? String(cursor) : '',
  };
};

// The ads of one campaign as they are now.
const readCampaignAds = async (campaignId, token) => {
  const rows = await graphAll(`${encodeURIComponent(campaignId)}/ads`, { fields: AD_FIELDS, limit: 50 }, token);
  return { ads: rows.map((row) => adOf(row, row.account_id ? `act_${row.account_id}` : '')).filter((ad) => ad.metaId), cut: Boolean(rows.cut) };
};

// The ads with these ids as they are now. An id Meta no longer has (the ad was deleted there) is not in the answer.
// One deleted id makes Meta refuse the whole group, so such a group is asked again one ad at a time.
const readAds = async (ids, token) => {
  const found = [];
  const take = (row) => { if (row && typeof row === 'object' && row.id) found.push(adOf(row, row.account_id ? `act_${row.account_id}` : '')); };
  for (let i = 0; i < ids.length; i += IDS_PER_CALL) {
    const group = ids.slice(i, i + IDS_PER_CALL);
    try {
      Object.values(await graphGet('', { ids: group.join(','), fields: AD_FIELDS }, token) || {}).forEach(take);
    } catch (error) {
      if (!onlyThis(error)) throw error;
      for (const id of group) {
        try { take(await graphGet(encodeURIComponent(id), { fields: AD_FIELDS }, token)); } catch (single) { if (!onlyThis(single)) throw single; }
      }
    }
  }
  return found;
};

// The ads of one campaign as they are now, and the campaign itself.
const readCampaign = async (campaignId, token) => {
  const id = encodeURIComponent(campaignId);
  const [campaign, rows] = await Promise.all([
    graphGet(id, { fields: `${CAMPAIGN_FIELDS},account_id` }, token),
    graphAll(`${id}/ads`, { fields: AD_FIELDS, limit: 50 }, token),
  ]);
  const accountId = campaign.account_id ? `act_${campaign.account_id}` : '';
  return { campaign: campaignOf(campaign, accountId), ads: rows.map((row) => adOf(row, accountId)).filter((ad) => ad.metaId), cut: Boolean(rows.cut) };
};

module.exports = { readCampaignPage, readCampaignAds, readAds, readCampaign, campaignOf, adOf, deepFind };
