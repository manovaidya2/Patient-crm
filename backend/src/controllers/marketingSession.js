const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { SUPER_ADMIN } = require('../constants/platform');
const { tokenStillValid } = require('../utils/sessionGuard');

const audience = 'marketing-embedded';

// Called after protect and requireSuperAdmin. The frame never receives the CRM
// bearer token. Its grant has no CRM id claim and cannot outlive that login.
function marketingSession(req, res) {
  const { iat, exp } = jwt.decode(req.headers.authorization.slice(7));
  const token = jwt.sign({ sub: String(req.user._id), aud: audience, iat, exp }, process.env.JWT_SECRET);
  res.set('Cache-Control', 'no-store').json({ token });
}

// Recheck the original account on every request, including after a role change.
async function marketingOwner(claims) {
  if (claims.aud !== audience || !claims.sub || !claims.exp) return null;
  const user = await User.findById(claims.sub).select('name email role isActive passwordChangedAt').lean();
  if (!user?.isActive || user.role !== SUPER_ADMIN || !tokenStillValid(user, claims)) return null;
  // Marketing uses a separate Mongoose version. Pass a string across the
  // boundary so its own driver casts the ID for alerts, tasks and audit logs.
  return { _id: String(user._id), name: user.name, email: user.email, role: 'owner', title: 'Super Admin', fromCrm: true };
}

module.exports = { marketingSession, marketingOwner };
