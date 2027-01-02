import Alert from "../models/Alert.js";
import { StrategyVersion } from "../models/StrategyVersion.js";
import { can } from "./accessService.js";

// Keep actionable requests separate from dismissible alerts and the task engine.
export const strategyRequestsFor = async (user, access) => {
  if (user.role !== "owner" || !can(access, "strategy", "e")) return [];
  return StrategyVersion.find({ status: "Pending Approval" })
    .select("version title submittedAt")
    .sort("-submittedAt")
    .lean();
};

// Alerts (R.1 source 5, spec §10). `key` makes raising idempotent: the same condition never duplicates.
export const raiseAlert = async ({ key, type, targetRole, targetUser, text, link, severity = "warn" }) => {
  try {
    if (key) {
      return await Alert.findOneAndUpdate(
        { key },
        { $setOnInsert: { key, type, targetRole, targetUser, text, link, severity, createdAt: new Date() } },
        { upsert: true, new: true }
      );
    }
    return await Alert.create({ type, targetRole, targetUser, text, link, severity });
  } catch (err) {
    if (err.code !== 11000) console.error("Alert failed:", err.message);
    return null;
  }
};

export const alertsFor = async (user, { open = true, access } = {}) => {
  const items = await Alert.find({
    $or: [{ targetUser: user._id }, { targetRole: user.role }, ...(user.role === "owner" ? [{ targetRole: "head" }] : [])],
    ...(open ? { acknowledgedAt: null } : {}),
  })
    .sort("-createdAt")
    .limit(100)
    .lean();
  return access ? items.filter(({ link }) => !link || can(access, link.replace(/^#?\//, "").split(/[/?#]/, 1)[0])) : items;
};
