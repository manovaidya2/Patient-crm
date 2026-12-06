import mongoose from "mongoose";

// Proposal / approval (spec §4.10). Budget changes above the limit go to the Owner.
const proposalSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    kind: { type: String, enum: ["budget", "strategy", "claim", "playbook", "publish", "other"], default: "other" },
    reason: { type: String, required: true },
    impact: String,
    risk: String,
    amount: Number,
    needsOwner: { type: Boolean, default: false },
    status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending" },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    decidedAt: Date,
    decisionNote: String,
    ref: { model: String, id: String },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

export default mongoose.model("Proposal", proposalSchema);
