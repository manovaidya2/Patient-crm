import mongoose from "mongoose";
import { ROLE_KEYS } from "../config/roles.js";
import { platformDefaults } from "../config/platformDefaults.js";

const requiredText = { type: String, required: true, trim: true };
const role = { ...requiredText, enum: ROLE_KEYS };
const schema = new mongoose.Schema({
  key: { ...requiredText, unique: true },
  name: requiredText,
  owner: role,
  goal: String,
  color: { ...requiredText, match: /^--c[1-6]$/ },
  strategies: [{ text: requiredText, status: { ...requiredText, enum: ["Active", "Testing", "Retired"] } }],
  kpis: [{ label: requiredText, target: { type: Number, required: true }, actual: Number }],
  audit: [{ text: requiredText, done: Boolean }],
  audited: String,
  updates: [{ date: requiredText, text: requiredText, relevance: { ...requiredText, enum: ["High", "Medium", "Low"] }, decision: String, owner: role, outcome: String }],
}, { timestamps: true, optimisticConcurrency: true });

export const HubPlatform = mongoose.model("HubPlatform", schema);

export function mergePlatforms(saved) {
  const entries = new Map(platformDefaults.map(p => [p.key, p]));
  for (const p of saved) entries.set(p.key, p);
  return [...entries.values()];
}
