import mongoose from "mongoose";

const ObjectId = mongoose.Schema.Types.ObjectId;
const schema = new mongoose.Schema({
  person: { type: ObjectId, ref: "User", required: true, index: true },
  createdBy: { type: ObjectId, ref: "User", required: true },
  kind: { type: String, enum: ["okr", "growth", "feedback", "warning", "review", "incentive"], required: true },
  title: { type: String, required: true, trim: true, maxlength: 300 },
  notes: { type: String, trim: true, maxlength: 4000 },
  evidence: { type: String, trim: true, maxlength: 1500 },
  response: { type: String, trim: true, maxlength: 2000 },
  scope: { type: String, enum: ["individual", "department", "company"] },
  quarter: String,
  department: String,
  results: [{ _id: false, name: { type: String, required: true, trim: true, maxlength: 200 }, start: Number, target: Number, current: Number }],
  category: String,
  level: { type: Number, min: 1, max: 4 },
  behaviour: { type: Number, min: 0, max: 100 },
  rating: { type: Number, min: 1, max: 5 },
  decision: String,
  well: { type: String, maxlength: 4000 },
  gaps: { type: String, maxlength: 4000 },
  nextReview: String,
  snapshot: { from: String, to: String, checklist: Number, score: Number, overall: Number },
  hike: { type: Number, min: 0, max: 100 },
  points: { type: Number, min: 0, max: 23 },
  amount: { type: Number, min: 0 },
  month: String,
  status: String,
  acknowledgedAt: Date,
  reviewedBy: { type: ObjectId, ref: "User" },
}, { timestamps: true, optimisticConcurrency: true });
schema.index({ kind: 1, person: 1, createdAt: -1 });
schema.index({ person: 1, month: 1 }, { unique: true, partialFilterExpression: { kind: "incentive" } });
export default mongoose.model("MarketingPerformanceEntry", schema);
