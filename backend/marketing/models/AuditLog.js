import mongoose from "mongoose";

// Immutable audit trail (spec §11): create, edit, approve, delete, correction, access change, AI call, publish, send.
const auditLogSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  userName: String,
  role: String,
  action: { type: String, required: true },
  entity: { type: String, required: true },
  entityId: String,
  label: String,
  before: mongoose.Schema.Types.Mixed,
  after: mongoose.Schema.Types.Mixed,
  at: { type: Date, default: Date.now, index: true },
});

const immutable = function block(next) {
  next(new Error("Audit rows cannot be changed or deleted."));
};
["updateOne", "updateMany", "findOneAndUpdate", "deleteOne", "deleteMany", "findOneAndDelete", "replaceOne"].forEach((op) =>
  auditLogSchema.pre(op, immutable)
);

export default mongoose.model("AuditLog", auditLogSchema);
