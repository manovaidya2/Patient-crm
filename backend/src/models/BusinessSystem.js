const mongoose = require('mongoose');

// A business system the Super Admin added in their settings (Marketing, Sales, Finance, ...). Each one is a tab on top
// of the Super Admin's sidebar. "Operation" (the current CRM) is built in and is not stored here.
// The key is the system's code name (page addresses, sidebar registry): set once from the name and never changed.
const businessSystemSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, lowercase: true, trim: true, match: /^[a-z][a-z0-9-]{1,39}$/ },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, trim: true, maxlength: 300, default: '' },
    // Hidden systems stay in the settings list but get no tab.
    isActive: { type: Boolean, default: true },
    // Tab order (smaller first). Operation is always first.
    order: { type: Number, default: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    createdByName: { type: String, trim: true, default: '' },
    updatedByName: { type: String, trim: true, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('BusinessSystem', businessSystemSchema);
