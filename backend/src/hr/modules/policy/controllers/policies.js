const { asyncHandler } = require('../../../../middleware/errorHandler');
const input = require('../../../utils/input');
const { today } = require('../../../utils/dates');
const { isWorking } = require('../../../utils/person');
const { logActivity } = require('../../../services/activity');
const { HrPolicy, HrPolicyAck } = require('../models');
const { ensurePolicies } = require('../utils/library');
const { lists } = require('../utils/defaults');
const { fail, isId, isAdmin, peopleIndex, ensureProfile, personOfAnyId } = require('./common');

// Policies: everyone in HR reads them and records acknowledgements; the HR Admin and the Super Admin write them.
// An acknowledgement is for one version: a new version asks everyone again.
const viewPolicy = (p, acked, total) => ({
  id: String(p._id), key: p.key, title: p.title, category: p.category, version: p.version, effectiveFrom: p.effectiveFrom, text: p.text,
  isActive: p.isActive !== false, acknowledged: acked, total, updatedByName: p.updatedByName, updatedAt: p.updatedAt,
  versions: (p.versions || []).map((v) => ({ version: v.version, effectiveFrom: v.effectiveFrom, at: v.at, byName: v.byName })),
});

// The working people (with their HR record id when they have one) and the current-version acknowledgements.
const ackState = async () => {
  await ensurePolicies();
  const [policies, { people }] = await Promise.all([HrPolicy.find({}).sort({ isActive: -1, category: 1, title: 1 }).lean(), peopleIndex()]);
  const working = people.filter(isWorking);
  const acks = await HrPolicyAck.find({ policy: { $in: policies.map((p) => p._id) } }).lean();
  // policyId -> profileId -> ack of the current version
  const current = new Map(policies.map((p) => [String(p._id), new Map()]));
  const versionOf = new Map(policies.map((p) => [String(p._id), p.version]));
  acks.forEach((a) => { if (versionOf.get(String(a.policy)) === a.version) current.get(String(a.policy)).set(String(a.employee), a); });
  return { policies, working, current };
};

// @route GET /api/hr/policy/policies
const listPolicies = asyncHandler(async (req, res) => {
  const { policies, working, current } = await ackState();
  const result = policies.map((p) => {
    const map = current.get(String(p._id));
    const acked = working.filter((person) => person.profileId && map.has(person.profileId));
    return { ...viewPolicy(p, acked.length, working.length), pending: working.filter((person) => !(person.profileId && map.has(person.profileId))).map((person) => ({ id: person.id, name: person.name })) };
  });
  res.json({ success: true, policies: result, categories: lists.policyCategories, canEdit: isAdmin(req) });
});

// @route GET /api/hr/policy/policies/acks   The grid: every working person x every policy in use.
const ackGrid = asyncHandler(async (req, res) => {
  const { policies, working, current } = await ackState();
  const live = policies.filter((p) => p.isActive !== false);
  res.json({
    success: true,
    policies: live.map((p) => ({ id: String(p._id), title: p.title, version: p.version })),
    people: working.map((person) => ({
      id: person.id, name: person.name, department: person.department,
      acks: Object.fromEntries(live.map((p) => { const a = person.profileId && current.get(String(p._id)).get(person.profileId); return [String(p._id), a ? a.date : '']; })),
    })),
  });
});

const readPolicy = (body = {}) => {
  const value = {};
  if (body.title !== undefined) { value.title = input.text(body.title, 120); if (value.title.length < 3) return { error: 'Name the policy' }; }
  if (body.category !== undefined) { if (!lists.policyCategories.includes(body.category)) return { error: 'Choose the category' }; value.category = body.category; }
  if (body.effectiveFrom !== undefined) { const day = input.day(body.effectiveFrom); if (day === undefined) return { error: 'Enter a valid "effective from" date' }; value.effectiveFrom = day; }
  if (body.text !== undefined) { value.text = input.longText(body.text, 10000); if (value.text.length < 10) return { error: 'Write the policy text' }; }
  if (body.isActive !== undefined) value.isActive = body.isActive === true || body.isActive === 'true';
  return { value };
};
const versionPattern = /^\d{1,3}(\.\d{1,3}){0,2}$/;

// @route POST /api/hr/policy/policies   (HR Admin / Super Admin)
const createPolicy = asyncHandler(async (req, res) => {
  const { value, error } = readPolicy({ category: 'Conduct', effectiveFrom: today(), ...req.body });
  if (error) return fail(res, 400, error);
  if (!value.title || !value.text) return fail(res, 400, 'Name the policy and write its text');
  const version = input.text(req.body?.version || '1.0', 12);
  if (!versionPattern.test(version)) return fail(res, 400, 'Version: numbers like 1.0 or 2.1');
  const doc = await HrPolicy.create({ ...value, version, updatedByName: req.user.name || '' });
  logActivity(req, { area: 'policies', action: 'Policy added', text: `Added the policy "${doc.title}" (v${doc.version})`, refType: 'policy', refId: doc._id });
  res.status(201).json({ success: true });
});

// @route PATCH /api/hr/policy/policies/:id   (HR Admin / Super Admin)
// { newVersion: '1.1', ... } publishes a new version: the old text is kept and everyone acknowledges again.
// Without newVersion it corrects the current text (acknowledgements stay).
const updatePolicy = asyncHandler(async (req, res) => {
  const doc = isId(req.params.id) ? await HrPolicy.findById(req.params.id) : null;
  if (!doc) return fail(res, 404, 'Policy not found');
  const { value, error } = readPolicy(req.body);
  if (error) return fail(res, 400, error);
  const newVersion = req.body?.newVersion ? input.text(req.body.newVersion, 12) : '';
  if (newVersion) {
    if (!versionPattern.test(newVersion)) return fail(res, 400, 'Version: numbers like 1.1 or 2.0');
    if (newVersion === doc.version || (doc.versions || []).some((v) => v.version === newVersion)) return fail(res, 400, `Version ${newVersion} was already used. Give the new version a new number.`);
    doc.versions.push({ version: doc.version, text: doc.text, effectiveFrom: doc.effectiveFrom, at: new Date(), byName: req.user.name || '' });
    doc.version = newVersion;
    if (value.effectiveFrom === undefined) value.effectiveFrom = today();
  }
  doc.set({ ...value, updatedByName: req.user.name || '' });
  await doc.save();
  logActivity(req, { area: 'policies', action: newVersion ? 'New policy version' : 'Policy edited', text: newVersion ? `Published "${doc.title}" v${doc.version}: everyone acknowledges again` : `Edited "${doc.title}"`, refType: 'policy', refId: doc._id });
  res.json({ success: true });
});

// @route POST /api/hr/policy/policies/:id/acks   { personId, acknowledged, date? }  Records (or removes) one person's
// acknowledgement of the current version.
const setAck = asyncHandler(async (req, res) => {
  const policy = isId(req.params.id) ? await HrPolicy.findById(req.params.id).lean() : null;
  if (!policy || policy.isActive === false) return fail(res, 404, 'Policy not found');
  const body = req.body || {};
  const person = await personOfAnyId(body.personId);
  if (!person) return fail(res, 404, 'This person was not found');
  const date = body.date ? input.day(body.date) : today();
  if (!date || date > today()) return fail(res, 400, 'Enter the date it was acknowledged (today or earlier)');
  const acknowledged = body.acknowledged !== false && body.acknowledged !== 'false';
  if (acknowledged) {
    const profile = await ensureProfile(body.personId, req);
    await HrPolicyAck.updateOne({ policy: policy._id, employee: profile._id, version: policy.version }, { $set: { date, byName: req.user.name || '' } }, { upsert: true });
  } else if (person.profileId) {
    await HrPolicyAck.deleteOne({ policy: policy._id, employee: person.profileId, version: policy.version });
  }
  logActivity(req, { area: 'policies', action: acknowledged ? 'Policy acknowledged' : 'Acknowledgement removed', text: `${person.name} ${acknowledged ? 'acknowledged' : 'no longer marked as acknowledging'} "${policy.title}" v${policy.version}`, refType: 'policy', refId: policy._id });
  res.json({ success: true, date: acknowledged ? date : '' });
});

module.exports = { listPolicies, ackGrid, createPolicy, updatePolicy, setAck };
