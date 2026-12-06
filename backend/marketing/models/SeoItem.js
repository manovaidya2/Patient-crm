import mongoose from "mongoose";

// SEO records other than keywords (spec §4.9), typed by kind:
// gsc_week, query, page_review, backlink, gbp_action, gbp_week, competitor, report, article, tech_item
export const SEO_KINDS = ["gsc_week", "query", "page_review", "backlink", "gbp_action", "gbp_week", "competitor", "report", "article", "tech_item"];

const seoItemSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: SEO_KINDS, required: true, index: true },
    key: String, // natural key for idempotent writes (week, query|week, url, site)
    week: String,
    date: String,
    title: String,
    url: String,
    status: String,
    data: { type: mongoose.Schema.Types.Mixed, default: {} },
    score: Number,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, minimize: false }
);
seoItemSchema.index({ kind: 1, key: 1 }, { unique: true, partialFilterExpression: { key: { $type: "string" } } });

export default mongoose.model("SeoItem", seoItemSchema);
