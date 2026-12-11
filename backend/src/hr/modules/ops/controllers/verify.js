const mongoose = require('mongoose');
const { asyncHandler } = require('../../../../middleware/errorHandler');
const { logActivity } = require('../../../services/activity');
const input = require('../../../utils/input');
const { today: todayOf, addDays } = require('../../../utils/dates');
const { PROOF_TYPES } = require('../library');
const { HrOpsTick, HrOpsConfig } = require('../models/tasks');
const S = require('../service');

const fail = (res, status, message) => res.status(status).json({ success: false, message });

// @route GET /api/hr/ops/verify   (HR Admin / Super Admin) Spot checks waiting, and trust per person (30 days).
const list = asyncHandler(async (req, res) => {
  const since = addDays(todayOf(), -29);
  const [pending, recent, logins, config] = await Promise.all([
    HrOpsTick.find({ verdict: 'pending', undone: false }).sort({ at: -1 }).limit(200).lean(),
    HrOpsTick.find({ day: { $gte: since } }).select('user userName verdict burst').lean(),
    S.hrLogins({ activeOnly: false }),
    S.loadConfig(),
  ]);
  const trust = logins.map((login) => {
    const mine = recent.filter((t) => String(t.user) === login.id);
    const passed = mine.filter((t) => t.verdict === 'pass').length;
    const failed = mine.filter((t) => t.verdict === 'fail').length;
    return {
      id: login.id, name: login.name, level: login.level,
      ticks: mine.filter((t) => t.verdict !== 'system').length, system: mine.filter((t) => t.verdict === 'system').length,
      passed, failed, waiting: mine.filter((t) => t.verdict === 'pending').length, bursts: mine.filter((t) => t.burst).length,
      trust: passed + failed ? Math.round((passed / (passed + failed)) * 100) : null,
    };
  }).filter((row) => row.ticks || row.system || row.waiting);
  res.json({
    success: true,
    pending: pending.map((t) => ({
      id: String(t._id), taskText: t.taskText, userName: t.userName, day: t.day, at: t.at, why: t.why, proofType: t.proofType, proofName: PROOF_TYPES[t.proofType]?.name || t.proofType,
      proof: t.proof, hasFile: Boolean(t.file), fileName: t.fileName, own: String(t.user) === String(req.user._id),
    })),
    trust, config: S.viewConfig(config),
  });
});

// @route POST /api/hr/ops/verify/:id   { verdict: pass | fail, note }   A failed check unticks the task (kept on record).
const decide = asyncHandler(async (req, res) => {
  const tick = mongoose.isValidObjectId(req.params.id) ? await HrOpsTick.findById(req.params.id) : null;
  if (!tick || tick.undone) return fail(res, 404, 'This ticked task was not found');
  if (tick.verdict !== 'pending') return fail(res, 400, 'This task is not waiting for a check');
  if (String(tick.user) === String(req.user._id)) return fail(res, 400, 'You cannot check your own task');
  const verdict = req.body?.verdict;
  if (!['pass', 'fail'].includes(verdict)) return fail(res, 400, 'Choose Passed or Failed');
  const note = input.text(req.body?.note, 500);
  if (verdict === 'fail' && note.length < 5) return fail(res, 400, 'Write what did not match');
  Object.assign(tick, { verdict, verifyNote: note, verifiedBy: req.user._id, verifiedByName: req.user.name, verifiedAt: new Date(), undone: verdict === 'fail' });
  await tick.save();
  logActivity(req, { area: 'verify', action: verdict === 'pass' ? 'Check passed' : 'Check failed', text: `${verdict === 'pass' ? 'Passed' : 'Failed'}: ${tick.taskText.slice(0, 120)} (${tick.userName})`, refType: 'tick', refId: tick._id });
  res.json({ success: true });
});

// @route PUT /api/hr/ops/config   { verifyPct, callTarget, wChecklist, wKpi, scoreFrom }   (HR Admin / Super Admin)
const saveConfig = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const value = {};
  const num = (key, min, max, message) => {
    if (body[key] === undefined) return '';
    const n = input.wholeNumber(body[key], min, max);
    if (n === undefined || n === null) return message;
    value[key] = n; return '';
  };
  const problem = num('verifyPct', 0, 100, 'Spot-check share: a percent from 0 to 100')
    || num('callTarget', 1, 500, 'Candidate calls a day: a number from 1 to 500')
    || num('wChecklist', 0, 100, 'Checklist weight: a percent from 0 to 100')
    || num('wKpi', 0, 100, 'KPI weight: a percent from 0 to 100');
  if (problem) return fail(res, 400, problem);
  if (body.scoreFrom !== undefined) { const day = input.day(body.scoreFrom); if (day === undefined) return fail(res, 400, 'Enter a valid date for "Scoring counts from"'); value.scoreFrom = day; }
  if (!Object.keys(value).length) return fail(res, 400, 'Nothing to save');
  const current = S.viewConfig(await S.loadConfig());
  if ((value.wChecklist ?? current.wChecklist) + (value.wKpi ?? current.wKpi) !== 100) return fail(res, 400, 'The checklist and KPI weights must add up to 100');
  const doc = await HrOpsConfig.findOneAndUpdate({ key: 'main' }, { $set: { ...value, updatedByName: req.user.name } }, { new: true }).lean();
  logActivity(req, { area: 'verify', action: 'Settings changed', text: `Ops settings changed: ${Object.keys(value).join(', ')}`, refType: 'config' });
  res.json({ success: true, config: S.viewConfig(doc) });
});

module.exports = { list, decide, saveConfig };
