import mongoose from "mongoose";

const claimRuleSchema = new mongoose.Schema(
  {
    label: { type: String, required: true },
    pattern: { type: String, required: true },
    severity: { type: String, enum: ["block", "warn"], default: "block" },
    context: { type: String, enum: ["all", "ad"], default: "all" },
    reason: { type: String, required: true },
    active: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

export default mongoose.model("ClaimRule", claimRuleSchema);
