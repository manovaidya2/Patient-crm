import mongoose from "mongoose";

// One row per server-side Claude call (spec §7.4): purpose, tokens, cost, who triggered it.
const aiCallSchema = new mongoose.Schema({
  purpose: { type: String, required: true },
  model: String,
  tokensIn: { type: Number, default: 0 },
  tokensOut: { type: Number, default: 0 },
  costUsd: { type: Number, default: 0 },
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  ok: Boolean,
  error: String,
  claimBlocked: Boolean,
  at: { type: Date, default: Date.now, index: true },
});

export default mongoose.model("AiCall", aiCallSchema);
