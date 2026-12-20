import { DEFAULT_SETTINGS } from "../config/seedData.js";
import Setting from "../models/Setting.js";

let cache = null;
export const invalidateSettings = () => { cache = null; };
let cacheAt = 0;

const merge = (base, over) => {
  const out = { ...base };
  for (const [k, v] of Object.entries(over || {})) {
    out[k] = v && typeof v === "object" && !Array.isArray(v) && base[k] && typeof base[k] === "object" ? { ...base[k], ...v } : v;
  }
  return out;
};

export const getSettings = async () => {
  if (cache && Date.now() - cacheAt < 30000) return cache;
  const row = await Setting.findOne({ key: "marketing" }).lean();
  cache = merge(DEFAULT_SETTINGS, row?.data);
  cacheAt = Date.now();
  return cache;
};

export const saveSettings = async (patch, userId) => {
  const current = await getSettings();
  const data = merge(current, patch);
  await Setting.findOneAndUpdate({ key: "marketing" }, { data, updatedBy: userId }, { upsert: true, new: true });
  cache = null;
  return { before: current, after: data };
};
