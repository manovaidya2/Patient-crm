import { BOSS_ROLES } from "../config/roles.js";
import { can, getAccessFor } from "../services/accessService.js";
import { asyncHandler } from "../utils/asyncHandler.js";

// Access is enforced on the server for every route, not only by hiding menu items (spec §11).
export const loadAccess = asyncHandler(async (req, res, next) => {
  req.access = await getAccessFor(req.user.role);
  next();
});

export const requirePage = (pages, level = "v") =>
  asyncHandler(async (req, res, next) => {
    if (!req.access) req.access = await getAccessFor(req.user.role);
    const list = Array.isArray(pages) ? pages : [pages];
    if (list.some((p) => can(req.access, p, level))) return next();
    return res.status(403).json({ success: false, message: "You do not have access to this page." });
  });

export const bossOnly = (req, res, next) =>
  BOSS_ROLES.includes(req.user?.role) ? next() : res.status(403).json({ success: false, message: "Only the Owner or Marketing Head can do this." });

export const ownerOnly = (req, res, next) =>
  req.user?.role === "owner" ? next() : res.status(403).json({ success: false, message: "Only the Marketing Owner can manage accounts and role permissions." });

export const isBoss = (user) => BOSS_ROLES.includes(user?.role);
