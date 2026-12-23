const crypto = require('crypto');

// Keeps an outside account's access token unreadable in the database (AES-256-GCM). The key comes from
// INTEGRATIONS_SECRET in .env, or from JWT_SECRET when that is not set. If that secret is ever changed, the stored
// token can no longer be opened and the account must be connected again (nothing else is lost).
const PREFIX = 'v1';
const SALT = 'crm-integrations-v1';
const keys = new Map();

const keyOf = () => {
  const secret = String(process.env.INTEGRATIONS_SECRET || process.env.JWT_SECRET || '');
  if (secret.length < 8) throw Object.assign(new Error('The server has no secret to protect the token with. Set INTEGRATIONS_SECRET (or JWT_SECRET) in the backend .env.'), { statusCode: 500 });
  if (!keys.has(secret)) keys.set(secret, crypto.scryptSync(secret, SALT, 32));
  return keys.get(secret);
};

const seal = (plain) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyOf(), iv);
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return [PREFIX, iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':');
};

// The plain text, or '' when the value is missing, was changed, or was sealed with another secret.
const open = (sealed) => {
  const [prefix, iv, tag, data] = String(sealed || '').split(':');
  if (prefix !== PREFIX || !iv || !tag || !data) return '';
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyOf(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
};

// What may be shown of a token: its last 4 characters.
const tail = (plain) => String(plain || '').slice(-4);

module.exports = { seal, open, tail };
