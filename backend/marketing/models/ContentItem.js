import mongoose from "mongoose";
import { consentGuard } from "./consentGuard.js";

const { Mixed, ObjectId } = mongoose.Schema.Types;

// Content plan slot + production item (spec §4.5). A slot exists before it has a topic.
const contentItemSchema = new mongoose.Schema(
  {
    month: { type: String, index: true }, // YYYY-MM of posting
    postDate: { type: String, required: true },
    seedKey: String,
    platform: { type: String, required: true },
    format: { type: String, required: true },
    productionType: { type: String, enum: ["doctor", "faceless", "design", "text", "repurpose"], required: true },
    lane: { type: String, enum: ["plan", "fast", "ad"], default: "plan" },
    fastReason: String,
    title: { type: String, default: "" },
    pillar: String,
    funnel: String,
    brief: String,
    doctorReview: { type: Boolean, default: false },
    route: [String],
    stage: { type: String, default: "topic", index: true },
    deadlines: { type: Map, of: String, default: {} },
    done: { type: Map, of: new mongoose.Schema({ at: Date, by: { type: ObjectId, ref: "User" }, deadline: String, onTime: Boolean }, { _id: false }), default: {} },
    keyword: {
      primary: String,
      secondary: [String],
      intent: String,
      hashtags: [String],
      searchTitle: String,
      notes: String,
    },
    scriptLink: String,
    studioPiece: { type: ObjectId, ref: "StudioPiece" },
    work: { type: Mixed, default: {} },
    checklist: { type: Map, of: [String], default: {} },
    files: { script: String, raw: String, final: String, thumbA: String, thumbB: String, live: String, source: String },
    thumbChoice: { type: String, enum: ["A", "B", ""], default: "" },
    approvals: {
      med: { by: { type: ObjectId, ref: "User" }, at: Date },
      head: { by: { type: ObjectId, ref: "User" }, at: Date },
      final: { by: { type: ObjectId, ref: "User" }, at: Date },
    },
    sendBacks: [{ from: String, to: String, reason: String, by: { type: ObjectId, ref: "User" }, at: Date }],
    log: [{ step: String, action: String, by: { type: ObjectId, ref: "User" }, byName: String, at: { type: Date, default: Date.now } }],
    schedule: { tool: String, date: String, caption: String, cover: String },
    results: { reach: Number, saves: Number, shares: Number, comments: Number, likes: Number, follows: Number, leads: Number, dms: Number, watchPct: Number, at: Date },
    verdict: { code: String, action: String },
    testimonials: [{ type: ObjectId, ref: "Testimonial" }],
    author: { type: ObjectId, ref: "User" },
    assignee: { type: ObjectId, ref: "User" },
    ad: { type: ObjectId, ref: "Ad" },
    createdBy: { type: ObjectId, ref: "User" },
  },
  { timestamps: true, minimize: false }
);
consentGuard(contentItemSchema);

export default mongoose.model("ContentItem", contentItemSchema);
