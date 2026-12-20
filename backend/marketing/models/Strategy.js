import mongoose from "mongoose";
const text = { type: String, trim: true, maxlength: 3000, default: "" };
const common = {
  name: { ...text, required: true },
  order: { type: Number, default: 100 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
};
export const Segment = mongoose.model(
  "MarketingSegment",
  new mongoose.Schema(
    {
      ...common,
      status: { type: String, enum: ["Active", "Launching", "Planned"], default: "Planned" },
      goal: { type: Number, min: 0, default: 0, validate: Number.isSafeInteger },
      who: text,
      pain: text,
      trigger: text,
      objections: text,
      message: text,
      proof: text,
      channels: text,
    },
    { timestamps: true },
  ),
);
export const Competitor = mongoose.model(
  "MarketingCompetitor",
  new mongoose.Schema(
    {
      ...common,
      category: { type: String, enum: ["Direct", "Adjacent", "Attention"], default: "Direct" },
      threat: { type: String, enum: ["Low", "Medium", "High"], default: "Medium" },
      site: text,
      social: text,
      strengths: text,
      gap: text,
      keywords: text,
      checked: text,
    },
    { timestamps: true },
  ),
);
