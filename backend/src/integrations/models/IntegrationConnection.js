const mongoose = require('mongoose');

// One connected outside account per provider (Meta now; WhatsApp later uses the same Meta connection). It is made on
// the Super Admin's Integrations page. The access token is stored sealed (see ../secretBox.js) and is never sent to a
// browser. Disconnecting removes only the token: the record and everything fetched with it stay.
const adAccountSchema = new mongoose.Schema(
  {
    id: { type: String, required: true }, // "act_123..."
    accountId: { type: String, default: '' }, // "123..."
    name: { type: String, default: '' },
    currency: { type: String, default: '' },
    timezone: { type: String, default: '' },
    status: { type: Number, default: 0 }, // Meta's account_status number
    business: { id: { type: String, default: '' }, name: { type: String, default: '' } },
    // Whether the CRM reads this account's ads.
    use: { type: Boolean, default: true },
    // No longer in the token's list at the last check.
    missing: { type: Boolean, default: false },
  },
  { _id: false }
);

const pageSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    name: { type: String, default: '' },
    category: { type: String, default: '' },
    tasks: { type: [String], default: [] },
    // Whether the CRM reads this Page's lead forms and leads.
    use: { type: Boolean, default: true },
    missing: { type: Boolean, default: false },
  },
  { _id: false }
);

const integrationConnectionSchema = new mongoose.Schema(
  {
    provider: { type: String, required: true, unique: true, enum: ['meta'] },
    status: { type: String, enum: ['connected', 'disconnected'], default: 'connected' },
    token: { type: String, default: '', select: false }, // sealed
    tokenTail: { type: String, default: '' },
    // Who the token belongs to and what it may read, as Meta said at the last check.
    account: { id: { type: String, default: '' }, name: { type: String, default: '' } },
    app: { id: { type: String, default: '' }, name: { type: String, default: '' } },
    tokenType: { type: String, default: '' },
    // null = Meta did not say; 0 time = never expires is stored as neverExpires.
    expiresAt: { type: Date, default: null },
    neverExpires: { type: Boolean, default: false },
    // false = Meta did not say which permissions the token has (then nothing is shown as allowed or not).
    permissionsKnown: { type: Boolean, default: true },
    permissions: { type: [String], default: [] },
    declined: { type: [String], default: [] },
    adAccounts: { type: [adAccountSchema], default: [] },
    pages: { type: [pageSchema], default: [] },
    // The last check of the connection.
    checkedAt: { type: Date, default: null },
    checkOk: { type: Boolean, default: true },
    checkMessage: { type: String, default: '' },
    notes: { type: [String], default: [] }, // what could not be read at the last check (connection still works)
    connectedAt: { type: Date, default: null },
    connectedByName: { type: String, default: '' },
    disconnectedAt: { type: Date, default: null },
    disconnectedByName: { type: String, default: '' },
    updatedByName: { type: String, default: '' },
  },
  { timestamps: true, collection: 'integration_connections' }
);

module.exports = mongoose.models.IntegrationConnection || mongoose.model('IntegrationConnection', integrationConnectionSchema);
