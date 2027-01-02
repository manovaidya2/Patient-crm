const express = require('express');
const mongoose = require('mongoose');
const Entry = require('../models/ConcernLibraryEntry');
const { protect, authorize } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');

const router = express.Router();
const writers = authorize('admin', 'manager');
router.use(protect, authorize('admin', 'manager', 'assistant_doctor'));
const invalid = message => Object.assign(new Error(message), { statusCode: 400 });
const validatePayload = body => {
  if (!body || !['whatsapp', 'concern'].includes(body.kind)) throw invalid('Choose a valid library section');
  const result = { kind: body.kind };
  for (const [key, max, required] of [['title', 200, true], ['body', 10000, true], ['category', 80, false]]) {
    if (body[key] != null && typeof body[key] !== 'string') throw invalid(`Invalid ${key}`);
    result[key] = (body[key] || '').trim();
    if ((required && !result[key]) || result[key].length > max) throw invalid(`Enter ${key} within ${max} characters`);
  }
  return result;
};
router.get('/', asyncHandler(async (req, res) => {
  res.json({ entries: await Entry.find({}).sort({ updatedAt: -1, _id: -1 }).lean() });
}));
router.post('/', writers, asyncHandler(async (req, res) => {
  const entry = await Entry.create({ ...validatePayload(req.body), updatedByName: req.user.name });
  res.status(201).json({ entry });
}));
router.param('id', (req, res, next, id) => {
  if (!mongoose.isValidObjectId(id)) return res.status(400).json({ message: 'Invalid entry' });
  next();
});
router.put('/:id', writers, asyncHandler(async (req, res) => {
  const entry = await Entry.findByIdAndUpdate(req.params.id, { $set: { ...validatePayload(req.body), updatedByName: req.user.name } }, { new: true, runValidators: true });
  if (!entry) return res.status(404).json({ message: 'Entry no longer exists' });
  res.json({ entry });
}));
router.delete('/:id', writers, asyncHandler(async (req, res) => {
  const entry = await Entry.findByIdAndDelete(req.params.id);
  if (!entry) return res.status(404).json({ message: 'Entry no longer exists' });
  res.json({ success: true });
}));
module.exports = router;
module.exports.validatePayload = validatePayload;
