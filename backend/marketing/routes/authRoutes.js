import express from "express";
import rateLimit from "express-rate-limit";
import { DESK_NAME, LANDING, NAV, ROLE_KEYS, ROLE_NAME, ROLES } from "../config/roles.js";
import { protect } from "../middleware/auth.js";
import User from "../models/User.js";
import { getAccessFor } from "../services/accessService.js";
import { audit } from "../services/auditService.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { signRoleView, signToken } from "../utils/tokens.js";

const router = express.Router();
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });

// Each role sees only the pages where its level is not "n".
export const sessionFor = async (user, { fresh = false } = {}) => {
  const access = await getAccessFor(user.role, { fresh });
  const nav = NAV.map(([group, pages]) => [group, pages.filter(([key]) => access[key] && access[key] !== "n")]).filter(([, pages]) => pages.length);
  let landing = LANDING[user.role] || "myday";
  if (!access[landing] || access[landing] === "n") landing = nav[0]?.[1]?.[0]?.[0] || "";
  // A CRM Super Admin can preview a role even before team logins are created.
  const activeRoles = user.fromCrm ? ROLE_KEYS : await User.find({ isActive: true }).distinct("role");
  const dynamicRoles = ROLES.filter(([role]) => role === "owner" || role === user.role || activeRoles.includes(role));
  return {
    user: { _id: user._id, name: user.name, email: user.email, role: user.role, roleName: ROLE_NAME[user.role], title: user.title },
    access,
    nav,
    landing,
    deskName: DESK_NAME[user.role] || "My Desk",
    roles: dynamicRoles,
  };
};

router.get("/demo-credentials", (req, res) => {
  res.set("Cache-Control", "no-store");
  const loopback = ["127.0.0.1", "::1", "::ffff:127.0.0.1"];
  const localHost = ["localhost", "127.0.0.1", "[::1]"];
  const password = process.env.SEED_PASSWORD;
  if (
    process.env.NODE_ENV === "production" ||
    !loopback.includes(req.socket.remoteAddress) ||
    !localHost.includes(req.hostname)
  ) {
    return res.json({ success: true, data: { accounts: [] } });
  }
  const domain = process.env.SEED_EMAIL_DOMAIN || "manovaidya.local";
  const accounts = ROLES.map(([role, label]) => ({ role, label, email: `${role}@${domain}` }));
  const showPassword = process.env.SHOW_DEMO_CREDENTIALS === "true" && password?.length >= 8;
  res.json({ success: true, data: { accounts, password: showPassword ? password : undefined } });
});

router.post(
  "/login",
  loginLimiter,
  asyncHandler(async (req, res) => {
    const identifier = String(req.body.identifier || req.body.email || "").toLowerCase().trim();
    const password = String(req.body.password || "");
    const lookup = identifier.includes("@") ? { email: identifier } : { username: identifier };
    const user = await User.findOne(lookup).select("+password");
    if (!user || !user.isActive || !(await user.comparePassword(password))) {
      return res.status(401).json({ success: false, message: "Wrong username, email, or password." });
    }
    req.user = user;
    await audit(req, "login", "user", { id: user._id, label: user.email });
    res.json({ success: true, data: { token: signToken(user), ...(await sessionFor(user)) } });
  })
);

router.get(
  "/me",
  protect,
  asyncHandler(async (req, res) => res.json({ success: true, data: await sessionFor(req.user, { fresh: true }) }))
);

router.post(
  "/view-as",
  protect,
  asyncHandler(async (req, res) => {
    if (!req.crmGrant) return res.status(403).json({ success: false, message: "Only a CRM Super Admin can preview roles." });
    const role = req.body?.role;
    if (!ROLE_KEYS.includes(role)) return res.status(400).json({ success: false, message: "Unknown Marketing role." });
    const session = await sessionFor({ ...req.user, role }, { fresh: true });
    const token = signRoleView(req.crmGrant, role);
    res.set("Cache-Control", "no-store").json({ success: true, data: { ...session, token } });
  })
);

router.post(
  "/password",
  protect,
  asyncHandler(async (req, res) => {
    if (req.user.fromCrm) return res.status(403).json({ success: false, message: "Change your password in the CRM." });
    const user = await User.findById(req.user._id).select("+password");
    if (!(await user.comparePassword(String(req.body.current || "")))) return res.status(422).json({ success: false, message: "Current password is wrong." });
    if (String(req.body.next || "").length < 8) return res.status(422).json({ success: false, message: "New password needs at least 8 characters." });
    user.password = req.body.next;
    await user.save();
    await audit(req, "edit", "user", { id: user._id, label: "password changed" });
    res.json({ success: true, data: { token: signToken(user) } });
  })
);

export default router;
