import jwt from "jsonwebtoken";
import User from "../models/User.js";
import crmSession from "../../src/controllers/marketingSession.js";
import { ROLE_KEYS } from "../config/roles.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const protect = asyncHandler(async (req, res, next) => {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.split(" ")[1] : null;

  if (!token) {
    return res.status(401).json({ success: false, message: "Authentication token is required." });
  }

  const decoded = jwt.verify(token, process.env.JWT_SECRET);
  if (decoded.aud) {
    req.user = await crmSession.marketingOwner(decoded);
    if (!req.user) return res.status(401).json({ success: false, message: "Super Admin session is no longer active." });
    if (decoded.viewAs !== undefined) {
      if (!ROLE_KEYS.includes(decoded.viewAs)) return res.status(401).json({ success: false, message: "Invalid Marketing role." });
      req.user.role = decoded.viewAs;
    }
    req.crmGrant = decoded;
    return next();
  }
  const user = await User.findById(decoded.id);

  if (!user || !user.isActive) {
    return res.status(401).json({ success: false, message: "User is not active or no longer exists." });
  }

  if (user.passwordChangedAt && decoded.iat < Math.floor(user.passwordChangedAt.getTime() / 1000)) {
    return res.status(401).json({ success: false, message: "Password changed. Please sign in again." });
  }

  req.user = user;
  next();
});

export const authorize = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user?.role)) {
    return res.status(403).json({ success: false, message: "You do not have permission for this action." });
  }

  next();
};
