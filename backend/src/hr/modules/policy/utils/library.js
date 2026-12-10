// The starting libraries are copied into the database the first time a page needs them (never by a script), then
// HR edits them there. Each copy happens once: a library already present is left alone.
const defaults = require('./defaults');
const { HrPolicyLibrary, HrLetterTemplate, HrPolicy } = require('../models');

const once = {};
const runOnce = (key, fn) => { if (!once[key]) once[key] = fn().catch((error) => { delete once[key]; throw error; }); return once[key]; };

const ensureTemplates = () => runOnce('templates', async () => {
  if (await HrLetterTemplate.exists({})) return;
  await HrLetterTemplate.insertMany(defaults.templates.map((t) => ({ ...t, createdByName: 'Starting library' })));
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
  });
  return HrPolicyLibrary.findOne({ key: 'main' });
};

module.exports = { ensureTemplates, ensurePolicies, getLibrary };
