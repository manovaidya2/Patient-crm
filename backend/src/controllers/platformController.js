const mongoose = require('mongoose');
const BusinessSystem = require('../models/BusinessSystem');
const { asyncHandler } = require('../middleware/errorHandler');
const { OPERATION_SYSTEM, RESERVED_SYSTEM_KEYS, BUILT_SYSTEM_KEYS } = require('../constants/platform');

// The Super Admin's business systems: Operation (built in) first, then the ones added in settings, in tab order.
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const cleanText = (value, max) => String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
// "Digital Marketing" -> "digital-marketing"
const keyFromName = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/^[^a-z]+/, '').slice(0, 40).replace(/-+$/, '');
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const formatSystem = (doc) => ({
  id: String(doc._id),
  key: doc.key,
  name: doc.name,
  description: doc.description || '',
  builtIn: false,
  isActive: doc.isActive !== false,
  order: Number(doc.order || 0),
  createdByName: doc.createdByName || '',
  updatedByName: doc.updatedByName || '',
  createdAt: doc.createdAt || null,
  updatedAt: doc.updatedAt || null,
});

const allSystems = async () => {
  const docs = await BusinessSystem.find({}).sort({ order: 1, createdAt: 1 }).lean();
  return [{ ...OPERATION_SYSTEM }, ...docs.map(formatSystem)];
};

const nameTaken = async (name, exceptId = null) => {
  if (name.toLowerCase() === OPERATION_SYSTEM.name.toLowerCase()) return true;
  const filter = { name: { $regex: `^${escapeRegex(name)}$`, $options: 'i' } };
  if (exceptId) filter._id = { $ne: exceptId };
  return Boolean(await BusinessSystem.exists(filter));
};

const findSystem = async (id) => (mongoose.isValidObjectId(id) ? BusinessSystem.findById(id) : null);

// @route GET /api/platform/systems
const listSystems = asyncHandler(async (req, res) => {
  res.json({ success: true, systems: await allSystems() });
});

// @route POST /api/platform/systems   { name, description }
const createSystem = asyncHandler(async (req, res) => {
  const name = cleanText(req.body?.name, 60);
  const description = cleanText(req.body?.description, 300);
  if (name.length < 2) return fail(res, 400, 'Enter the system name (at least 2 characters)');
  const base = keyFromName(name);
  if (base.length < 2) return fail(res, 400, 'Use English letters (A-Z) in the name');
  if (await nameTaken(name)) return fail(res, 400, `A system named "${name}" already exists`);
  // A free code name: "marketing", else "marketing-2", ...
  let key = base;
  for (let n = 2; RESERVED_SYSTEM_KEYS.includes(key) || await BusinessSystem.exists({ key }); n += 1) key = `${base.slice(0, 36)}-${n}`;
  const last = await BusinessSystem.findOne({}).sort({ order: -1 }).select('order').lean();
  const doc = await BusinessSystem.create({
    key, name, description, order: Number(last?.order ?? -1) + 1,
    createdBy: req.user._id, createdByName: req.user.name || '',
  });
  res.status(201).json({ success: true, system: formatSystem(doc), systems: await allSystems() });
});

// @route PATCH /api/platform/systems/:id   { name?, description?, isActive? }  (the key never changes)
const updateSystem = asyncHandler(async (req, res) => {
  if (req.params.id === OPERATION_SYSTEM.id) return fail(res, 400, 'Operation is the built-in system and cannot be changed');
  const doc = await findSystem(req.params.id);
  if (!doc) return fail(res, 404, 'System not found');
  const body = req.body || {};
  if (body.name !== undefined) {
    const name = cleanText(body.name, 60);
    if (name.length < 2) return fail(res, 400, 'Enter the system name (at least 2 characters)');
    if (await nameTaken(name, doc._id)) return fail(res, 400, `A system named "${name}" already exists`);
    doc.name = name;
  }
  if (body.description !== undefined) doc.description = cleanText(body.description, 300);
  if (body.isActive !== undefined) doc.isActive = body.isActive === true || body.isActive === 'true';
  doc.updatedByName = req.user.name || '';
  await doc.save();
  res.json({ success: true, system: formatSystem(doc), systems: await allSystems() });
});

// @route PUT /api/platform/systems/order   { ids: [id, ...] }  (Operation stays first)
const reorderSystems = asyncHandler(async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String).filter((id) => id !== OPERATION_SYSTEM.id) : null;
  if (!ids || !ids.every((id) => mongoose.isValidObjectId(id))) return fail(res, 400, 'Send the systems in their new order');
  const docs = await BusinessSystem.find({}).select('_id').lean();
  const known = new Set(docs.map((d) => String(d._id)));
  if (ids.length !== known.size || new Set(ids).size !== ids.length || ids.some((id) => !known.has(id))) {
    return fail(res, 409, 'The list of systems changed. Reload the page and try again');
  }
  await BusinessSystem.bulkWrite(ids.map((id, order) => ({ updateOne: { filter: { _id: id }, update: { $set: { order } } } })));
  res.json({ success: true, systems: await allSystems() });
});

// @route DELETE /api/platform/systems/:id
// A system holds no records yet (its pages are not built), so removing it only removes its tab. Once a system stores
// its own data, check that data here first (hide the system instead of deleting it).
const deleteSystem = asyncHandler(async (req, res) => {
  if (req.params.id === OPERATION_SYSTEM.id) return fail(res, 400, 'Operation is the built-in system and cannot be removed');
  const doc = await findSystem(req.params.id);
  if (!doc) return fail(res, 404, 'System not found');
  // A system built in code keeps its own logins and records: it is hidden (switched off), never removed.
  if (BUILT_SYSTEM_KEYS.includes(doc.key)) return fail(res, 400, `${doc.name} has its own pages, logins and records. Hide it instead: that switches it off for its team and keeps everything.`);
  await doc.deleteOne();
  res.json({ success: true, systems: await allSystems() });
});

module.exports = { listSystems, createSystem, updateSystem, reorderSystems, deleteSystem, keyFromName };
