import AuditLog from "../models/AuditLog.js";

// Snapshot as plain JSON (Maps flattened, password never stored).
const plain = (v) => {
  if (v === undefined || v === null) return v;
  const obj = typeof v.toObject === "function" ? v.toObject({ flattenMaps: true }) : v;
  return JSON.parse(JSON.stringify(obj, (k, x) => (k === "password" ? undefined : x instanceof Map ? Object.fromEntries(x) : x)));
};

// Every create, edit, approve and delete writes an audit row: who, when, old value, new value.
export const audit = async (req, action, entity, { id, label, before, after } = {}) => {
  try {
    await AuditLog.create({
      user: req?.user?._id,
      userName: req?.user?.name || "System",
      role: req?.user?.role || "system",
      action,
      entity,
      entityId: id ? String(id) : after?._id ? String(after._id) : before?._id ? String(before._id) : undefined,
      label: label || after?.name || after?.title || after?.text || before?.title || undefined,
      before: plain(before),
      after: plain(after),
    });
  } catch (err) {
    console.error("Audit write failed:", err.message);
  }
};
