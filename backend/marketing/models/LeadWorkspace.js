import mongoose from "mongoose";
import { ROLE_KEYS } from "../config/roles.js";
const amount = { type: Number, min: 0, default: 0 };
const text = { type: String, trim: true, maxlength: 2000 };
const required = { ...text, required: true };
const day = { type: String, match: /^\d{4}-\d{2}-\d{2}$/ };
function model(name, fields) {
  const schema = new mongoose.Schema(
    { ...fields, createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, sample: Boolean },
    { timestamps: true },
  );
  return mongoose.model(name, schema);
}
export const Creative = model("MarketingCreative", {
  name: required,
  campaign: text,
  platform: { type: String, enum: ["meta", "google"] },
  format: text,
  spend: amount,
  impressions: amount,
  clicks: amount,
  views: amount,
  leads: amount,
  qualified: amount,
  appointments: amount,
  patients: amount,
});
export const Source = model("MarketingSourceFeedback", {
  source: required,
  spend: amount,
  leads: amount,
  contacted: amount,
  connected: amount,
  appointments: amount,
  attended: amount,
  patients: amount,
});
export const Context = model("MarketingAdContext", {
  campaign: required,
  message: text,
  offer: text,
  opening: text,
  faq: text,
  date: day,
});
export const Communication = model("MarketingSalesLog", {
  date: day,
  from: { type: String, enum: ["Sales", "Marketing"] },
  topic: required,
  decision: text,
  owner: { type: String, enum: ROLE_KEYS },
});
export const Spend = model("MarketingJourneySpend", {
  date: { ...day, required: true },
  platform: required,
  campaign: required,
  amount: { ...amount, required: true },
});
export const Cohort = model("MarketingJourneyCohort", {
  daily: { type: mongoose.Schema.Types.ObjectId, unique: true },
  campaign: text,
  disease: text,
  concern: text,
  city: text,
  ad: text,
  contacted: amount,
  consulted: amount,
  firstCall: amount,
  qualification: amount,
  booking: amount,
  consultation: amount,
  purchase: amount,
  touches: amount,
  exportedAt: Date,
});
