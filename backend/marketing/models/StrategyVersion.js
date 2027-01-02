import mongoose from "mongoose";

// Marketing strategy, one row per version (Business OS: Marketing Strategy → Strategy Approval → Planning).
// The Marketing Head writes and submits; the Owner approves or sends back with a reason.
export const STRATEGY_STATUS = ["Draft", "Pending Approval", "Sent Back", "Approved", "Superseded"];
const text = { type: String, trim: true, maxlength: 3000, default: "" };
const entry = {
  action: String,
  by: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  byName: String,
  at: { type: Date, default: Date.now },
  note: String,
};

const strategyVersionSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true, unique: true }, // strategy number, shown as #version
    title: { type: String, trim: true, maxlength: 200, default: "" },
    revisionOf: { type: mongoose.Schema.Types.ObjectId, ref: "MarketingStrategyVersion" }, // set on a revision of an approved strategy
    status: { type: String, enum: STRATEGY_STATUS, default: "Draft" },
    strategyPeriod: text,
    businessObjectives: text,
    targetAudience: text,
    positioningMessaging: text,
    platformStrategy: text,
    campaignPriorities: text,
    contentDirection: text,
    proposedBudget: text,
    successMetrics: text,
    expectedActions: text,
    reason: text, // last send-back reason from the Owner
    changedAfterApproval: { type: Boolean, default: false }, // edited after an approval; stays set so the Changes step still shows once it is approved again
    submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    submittedAt: Date,
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    decidedAt: Date,
    log: [entry],
  },
  { timestamps: true },
);

export const StrategyVersion = mongoose.model("MarketingStrategyVersion", strategyVersionSchema);
