import mongoose from "mongoose";

// Weekly platform numbers (spec §4.8). DMs are typed by the Social Manager; others come from APIs.
const platformWeekSchema = new mongoose.Schema(
  {
    week: { type: String, required: true },
    platform: { type: String, required: true },
    reach: Number,
    followers: Number,
    engagements: Number,
    dms: Number,
    organicLeads: Number,
    source: { type: String, default: "manual" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);
platformWeekSchema.index({ week: 1, platform: 1 }, { unique: true });

export default mongoose.model("PlatformWeek", platformWeekSchema);
