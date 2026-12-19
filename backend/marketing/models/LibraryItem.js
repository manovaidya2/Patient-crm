import mongoose from "mongoose";

// Libraries and reference lists (spec §4.7, §4.8): one collection, typed by kind.
export const LIBRARY_KINDS = ["hook", "swipe", "cta", "voice", "idea", "voc", "research", "adlearning", "trend", "series"];

const libraryItemSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: LIBRARY_KINDS, required: true, index: true },
    text: { type: String, required: true, trim: true },
    formula: String,
    pillar: String,
    platform: String,
    format: String,
    funnel: String,
    source: String,
    link: String,
    why: String,
    notes: String,
    uses: { type: Number, default: 0 },
    resultNote: String,
    // idea inbox
    impact: { type: Number, min: 1, max: 10 },
    confidence: { type: Number, min: 1, max: 10 },
    ease: { type: Number, min: 1, max: 10 },
    ice: Number,
    status: { type: String, default: "New" },
    // voice of customer
    heardFrom: String,
    timesHeard: { type: Number, default: 1 },
    contentMade: { type: Boolean, default: false },
    // research log / trend radar
    type: String,
    deskRole: String,
    action: String,
    useBefore: String,
    // ad learning
    week: String,
    variable: String,
    decision: String,
    cpql: Number,
    version: { type: Number, default: 1 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);
libraryItemSchema.pre("save", function ice(next) {
  if (this.kind === "idea" && this.impact && this.confidence && this.ease) this.ice = this.impact * this.confidence * this.ease;
  next();
});

export default mongoose.model("LibraryItem", libraryItemSchema);
