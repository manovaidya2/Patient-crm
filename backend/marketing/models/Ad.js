import mongoose from "mongoose";
import { consentGuard } from "./consentGuard.js";

const { ObjectId } = mongoose.Schema.Types;

export const AD_STAGES = ["Idea", "Brief", "Script", "Creative", "Ready", "Testing", "Scaling", "Stopped"];

// Ad creative and ad test (spec §4.3).
const adSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true }, // Month | Audience | Variable | Version
    stage: { type: String, enum: AD_STAGES, default: "Idea" },
    week: String, // sprint week (Monday date)
    platform: { type: String, enum: ["meta", "google"], default: "meta" },
    extId: String,
    segment: String,
    angle: String,
    format: String,
    hookType: String,
    variable: String,
    impact: { type: Number, min: 1, max: 10, default: 5 },
    confidence: { type: Number, min: 1, max: 10, default: 5 },
    ease: { type: Number, min: 1, max: 10, default: 5 },
    hypothesis: String,
    budget: { type: Number, default: 0 },
    targetCpql: Number,
    provenWinner: { type: Boolean, default: false },
    copy: { hook: String, primary: String, headline: { type: String, maxlength: 40 }, button: String, script: String },
    files: { raw: String, project: String, final: String, thumbA: String, thumbB: String },
    link: String,
    launchDate: String,
    doctorReview: { type: Boolean, default: false },
    medApproved: { by: { type: ObjectId, ref: "User" }, at: Date },
    headApproved: { by: { type: ObjectId, ref: "User" }, at: Date },
    metrics: [
      {
        _id: false,
        date: String,
        spend: Number,
        impressions: Number,
        views3s: Number,
        clicks: Number,
        leads: Number,
        qualified: Number,
        frequency: Number,
        source: { type: String, default: "manual" },
      },
    ],
    verdict: { code: String, reason: String, action: String, at: Date },
    verdictHistory: [{ _id: false, code: String, at: Date }],
    day3: { spend: Number, leads: Number, qualified: Number, cpql: Number, ctr: Number, hookRate: Number, note: String, at: Date },
    decision: { week: String, decision: { type: String, enum: ["Scale up", "Keep running", "Iterate", "Stop", ""] }, learning: String, by: { type: ObjectId, ref: "User" }, at: Date },
    parent: { type: ObjectId, ref: "Ad" },
    testimonials: [{ type: ObjectId, ref: "Testimonial" }],
    contentItem: { type: ObjectId, ref: "ContentItem" },
    createdBy: { type: ObjectId, ref: "User" },
  },
  { timestamps: true }
);
consentGuard(adSchema);

export default mongoose.model("Ad", adSchema);
