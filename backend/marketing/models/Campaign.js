import mongoose from "mongoose";

const campaignSchema = new mongoose.Schema(
  {
    extId: String,
    name: { type: String, required: true },
    platform: { type: String, enum: ["meta", "google"], required: true },
    objective: String,
    audience: String,
    status: { type: String, default: "Active" },
    dailyBudget: { type: Number, default: 0 },
    funnel: String,
    segment: { type: String, enum: ["S1", "S2", "S3", "S4", "S5", ""], default: "" },
    spend: { type: Number, default: 0 },
    impressions: { type: Number, default: 0 },
    clicks: { type: Number, default: 0 },
    leads: { type: Number, default: 0 },
    qualified: { type: Number, default: 0 },
    appointments: { type: Number, default: 0 },
    patients: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export default mongoose.model("Campaign", campaignSchema);
