import mongoose from "mongoose";

// Keyword bank (spec §4.9). Score and time-to-rank are SYS (services/seoRules.js).
const keywordSchema = new mongoose.Schema(
  {
    keyword: { type: String, required: true, trim: true, lowercase: true, unique: true },
    cluster: String,
    intent: { type: String, enum: ["Local", "Commercial", "Info"], default: "Info" },
    targetPage: String,
    priority: { type: String, default: "Medium" },
    volume: { type: Number, default: 0 },
    difficulty: { type: Number, default: 0 },
    fit: { type: Number, min: 1, max: 3, default: 2 },
    status: { type: String, default: "New" },
    source: { type: String, default: "SEO" },
    ranks: [{ _id: false, week: String, position: Number }],
    score: Number,
    timeToRank: String,
    addedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

export default mongoose.model("Keyword", keywordSchema);
