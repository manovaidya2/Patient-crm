import mongoose from "mongoose";

const { Mixed, ObjectId } = mongoose.Schema.Types;

// Writer Studio piece, 8 gated steps (spec §4.6 and §7.3).
const studioPieceSchema = new mongoose.Schema(
  {
    step: { type: Number, default: 1, min: 1, max: 8 },
    status: { type: String, enum: ["Writing", "In review", "Changes requested", "Approved", "Parked"], default: "Writing" },
    brief: {
      format: { type: String, default: "reel" },
      title: String,
      pillar: String,
      segment: String,
      funnel: String,
      goal: String,
      cta: String,
      due: String,
      doctorReview: Boolean,
      primaryKeyword: String,
    },
    research: {
      pains: [String],
      refs: [{ text: String, link: String }],
      trendingHooks: [String],
      keywords: [String],
      facts: [String], // "fact | source"
    },
    angle: { insight: String, gap: String, pov: String, promise: String },
    hooks: [String],
    chosenHook: { type: Number, default: -1 },
    structure: { type: Mixed, default: {} },
    draft: String,
    caption: String,
    hashtags: [String],
    meta: { title: String, description: String, faqs: [String] },
    humanChecks: { type: Mixed, default: {} },
    quality: { score: Number, checks: Mixed, at: Date },
    claimIssues: { type: Mixed, default: [] },
    aiWritten: { type: Boolean, default: false },
    systemTicked: { type: Boolean, default: false },
    reviewNotes: [{ note: String, by: { type: ObjectId, ref: "User" }, at: Date }],
    reviewer: { type: ObjectId, ref: "User" },
    medApproved: { by: { type: ObjectId, ref: "User" }, at: Date },
    rework: { type: Number, default: 0 },
    firstPass: Boolean,
    submittedAt: Date,
    approvedAt: Date,
    results: { views: Number, saves: Number, shares: Number, comments: Number, leads: Number },
    learning: String,
    contentItem: { type: ObjectId, ref: "ContentItem" },
    author: { type: ObjectId, ref: "User" },
  },
  { timestamps: true, minimize: false }
);

export default mongoose.model("StudioPiece", studioPieceSchema);
