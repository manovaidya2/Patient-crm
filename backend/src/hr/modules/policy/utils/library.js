// The starting libraries are copied into the database the first time a page needs them (never by a script), then
// HR edits them there. Each copy happens once: a library already present is left alone.
const defaults = require('./defaults');
const { HrPolicyLibrary, HrLetterTemplate, HrPolicy } = require('../models');

const once = {};
const runOnce = (key, fn) => { if (!once[key]) once[key] = fn().catch((error) => { delete once[key]; throw error; }); return once[key]; };

// Templates added to the library later (e.g. "Regret after interview") are added by their key; a template HR already has
// (edited or archived) is never touched.
const ensureTemplates = () => runOnce('templates', async () => {
  const have = new Set((await HrLetterTemplate.find({}).select('key').lean()).map((t) => t.key));
  const missing = defaults.templates.filter((t) => !have.has(t.key));
  if (missing.length) await HrLetterTemplate.insertMany(missing.map((t) => ({ ...t, createdByName: 'Starting library' })));
});
const ensurePolicies = () => runOnce('policies', async () => {
  if (await HrPolicy.exists({})) return;
  await HrPolicy.insertMany(defaults.policies.map((p) => ({ ...p, updatedByName: 'Starting library' })));
});
// The library record (scenarios, exit checklist, culture).
const getLibrary = async () => {
  await runOnce('library', async () => {
    await HrPolicyLibrary.updateOne(
      { key: 'main' },
      { $setOnInsert: { key: 'main', scenarios: defaults.scenarios, exitChecklist: defaults.checklist, culture: defaults.culture } },
      { upsert: true }
    );
    // Exit scenarios added later join the end of an existing playbook (HR's own edits stay).
    const lib = await HrPolicyLibrary.findOne({ key: 'main' }).select('scenarios').lean();
    const keys = new Set((lib?.scenarios || []).map((s) => s.key || s.title));
    const missing = defaults.scenarios.filter((s) => !keys.has(s.key) && !keys.has(s.title));
    if (missing.length) await HrPolicyLibrary.updateOne({ key: 'main' }, { $push: { scenarios: { $each: missing } } });
  });
  return HrPolicyLibrary.findOne({ key: 'main' });
};

module.exports = { ensureTemplates, ensurePolicies, getLibrary };
