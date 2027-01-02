const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  kind: { type: String, enum: ['whatsapp', 'concern'], required: true },
  title: { type: String, trim: true, required: true, maxlength: 200 },
  category: { type: String, trim: true, default: '', maxlength: 80 },
  body: { type: String, trim: true, required: true, maxlength: 10000 },
  updatedByName: { type: String, default: '' },
}, { timestamps: true });
schema.index({ kind: 1, updatedAt: -1 });
module.exports = mongoose.model('ConcernLibraryEntry', schema);
