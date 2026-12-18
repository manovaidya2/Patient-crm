// Deleting HR records (HR Admin / Super Admin only). The record leaves its page, and a full copy is kept in "Deleted
// records" with who, when and why, from where it can be put back. The kinds and their rules: services/deleteKinds.js.
const mongoose = require('mongoose');
const HrDeleted = require('../models/HrDeleted');
const { KINDS, kindList, many } = require('../services/deleteKinds');
const { asyncHandler } = require('../../middleware/errorHandler');
const { logActivity } = require('../services/activity');
const input = require('../utils/input');

const fail = (res, status, message, extra = {}) => res.status(status).json({ success: false, message, ...extra });
const raw = (name) => mongoose.connection.db.collection(name);
const find = async (kindKey, id) => {
  const kind = KINDS[kindKey];
  if (!kind || !mongoose.isValidObjectId(id)) return {};
  const oid = new mongoose.Types.ObjectId(id);
  return { kind, doc: await raw(kind.model.collection.name).findOne(kind.locate ? kind.locate(oid) : { _id: oid }) };
};
const childrenOf = async (kind, doc) => Promise.all((kind.children ? kind.children(doc) : []).map(async (c) => ({ collectionName: c.model.collection.name, label: c.label, more: c.more, docs: await raw(c.model.collection.name).find(c.filter).toArray() })));
const checkOf = async (kind, doc) => {
  const blockers = (kind.blockers ? await kind.blockers(doc) : []).filter(Boolean);
  const children = (await childrenOf(kind, doc)).filter((c) => c.docs.length);
  return { blockers, children, also: children.map((c) => many(c.docs.length, c.label, c.more)) };
};

// @route GET /api/hr/admin/records/:kind/:id/check   What deleting this would do (read before the admin confirms).
const checkRecord = asyncHandler(async (req, res) => {
  const { kind, doc } = await find(req.params.kind, req.params.id);
  if (!kind) return fail(res, 400, 'This kind of record cannot be deleted here');
  if (!doc) return fail(res, 404, 'This record was not found. It may already be deleted.');
  const { blockers, also } = await checkOf(kind, doc);
  res.json({ success: true, kindLabel: kind.label, title: kind.title(doc), blockers, also });
});

// @route DELETE /api/hr/admin/records/:kind/:id   { reason }
const deleteRecord = asyncHandler(async (req, res) => {
  const { kind, doc } = await find(req.params.kind, req.params.id);
  if (!kind) return fail(res, 400, 'This kind of record cannot be deleted here');
  if (!doc) return fail(res, 404, 'This record was not found. It may already be deleted.');
  const reason = input.text(req.body?.reason ?? req.query.reason, 500);
  if (reason.length < 3) return fail(res, 400, 'Write why you are deleting it');
  const { blockers, children, also } = await checkOf(kind, doc);
  if (blockers.length) return fail(res, 409, `This cannot be deleted: ${blockers.join('; ')}.`, { blockers });
  const title = kind.title(doc);
  // The copy is saved first; only then do the records leave their pages.
  const kept = await HrDeleted.create({ kind: req.params.kind, kindLabel: kind.label, title, refId: String(doc._id), collectionName: kind.model.collection.name, doc, children, also, reason, by: req.user._id, byName: req.user.name || '' });
  for (const child of children) {
    // eslint-disable-next-line no-await-in-loop
    await raw(child.collectionName).deleteMany({ _id: { $in: child.docs.map((d) => d._id) } });
  }
  await raw(kind.model.collection.name).deleteOne({ _id: doc._id });
  logActivity(req, { area: kind.area || 'admin', action: `${kind.label} deleted`, text: `${title}${also.length ? ` (with ${also.join(', ')})` : ''}: ${reason}`, refType: 'deleted', refId: kept._id });
  res.json({ success: true, deletedId: String(kept._id), message: `${kind.label} deleted: ${title}. A copy is kept in Deleted records.` });
});

const view = (d) => ({
  id: String(d._id), kind: d.kind, kindLabel: d.kindLabel || KINDS[d.kind]?.label || d.kind, title: d.title, reason: d.reason, byName: d.byName, at: d.createdAt,
  also: d.also || [], restoredAt: d.restoredAt, restoredByName: d.restoredByName,
});

// @route GET /api/hr/admin/deleted
const listDeleted = asyncHandler(async (req, res) => {
  const rows = await HrDeleted.find({}).select('-doc -children').sort({ createdAt: -1 }).limit(300).lean();
  res.json({ success: true, deleted: rows.filter((d) => !d.restoredAt).map(view), restored: rows.filter((d) => d.restoredAt).slice(0, 50).map(view), kinds: kindList() });
});

// @route POST /api/hr/admin/deleted/:id/restore   Puts the record (and what was deleted with it) back as it was.
const restoreRecord = asyncHandler(async (req, res) => {
  const kept = mongoose.isValidObjectId(req.params.id) ? await HrDeleted.findById(req.params.id).lean() : null;
  if (!kept) return fail(res, 404, 'This deleted record was not found');
  if (kept.restoredAt) return fail(res, 400, 'This record was already put back');
  if (await raw(kept.collectionName).findOne({ _id: kept.doc._id }, { projection: { _id: 1 } })) return fail(res, 409, 'A record with this id is already there, so it cannot be put back');
  try {
    await raw(kept.collectionName).insertOne(kept.doc);
  } catch (error) {
    if (error?.code === 11000) return fail(res, 409, 'It cannot be put back: another record now uses the same unique value (for example the same phone or code).');
    throw error;
  }
  let skipped = 0;
  for (const child of kept.children || []) {
    for (const doc of child.docs || []) {
      // eslint-disable-next-line no-await-in-loop
      try { await raw(child.collectionName).insertOne(doc); } catch (error) { if (error?.code !== 11000) throw error; skipped += 1; }
    }
  }
  await HrDeleted.updateOne({ _id: kept._id }, { $set: { restoredAt: new Date(), restoredByName: req.user.name || '' } });
  logActivity(req, { area: KINDS[kept.kind]?.area || 'admin', action: `${kept.kindLabel} put back`, text: kept.title, refType: 'deleted', refId: kept._id });
  res.json({ success: true, message: `${kept.kindLabel} put back: ${kept.title}.${skipped ? ` ${skipped} linked record(s) were already there.` : ''}` });
});

module.exports = { checkRecord, deleteRecord, listDeleted, restoreRecord };
