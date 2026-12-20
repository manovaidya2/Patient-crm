import mongoose from "mongoose";
import { CHANNEL_KEYS } from "../config/seedData.js";

// marketing_daily_channel: one row per date x channel (spec §4.1). Counts only, never lead PII.
const dailyChannelSchema = new mongoose.Schema(
  {
    date: { type: String, required: true },
    channel: { type: String, enum: CHANNEL_KEYS, required: true },
    sample: Boolean,
    // Optional, mutually exclusive sales stages for this day's leads.
    stages: {
      unreached: Number,
      talking: Number,
      appointment: Number,
      purchased: Number,
      declined: Number,
      nurturing: Number,
      lost: Number,
    },
    spend: { type: Number, default: 0, min: 0 },
    leads: { type: Number, default: 0, min: 0 },
    qualified: { type: Number, default: 0, min: 0 },
    fake: { type: Number, default: 0, min: 0 },
    appointments: { type: Number, default: 0, min: 0 },
    patients: { type: Number, default: 0, min: 0 },
    source: { type: String, enum: ["api", "manual", "csv"], default: "manual" },
    corrections: [{ field: String, from: Number, to: Number, reason: String, by: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, at: Date }],
    confirmedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    confirmedAt: Date,
  },
  { timestamps: true }
);
dailyChannelSchema.index({ date: 1, channel: 1 }, { unique: true });

export default mongoose.model("DailyChannel", dailyChannelSchema);
