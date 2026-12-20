import TrackingItem from "../models/TrackingItem.js";
import { TRACKING_CHECKLIST } from "../config/seedData.js";

export function leadFunnel(rows) {
  const counts = { unreached: 0, talking: 0, appointment: 0, purchased: 0, declined: 0, nurturing: 0, lost: 0 };
  let total = 0;
  let sampleLeads = 0;
  let unknown = 0;
  for (const row of rows) {
    const leads = row.leads || 0;
    total += leads;
    if (row.sample) sampleLeads += leads;
    const stages = row.stages || {};
    const values = Object.keys(counts).map((key) => stages[key] ?? 0);
    const assigned = values.reduce((sum, value) => sum + value, 0);
    if (assigned > leads || values.some((value) => !Number.isSafeInteger(value) || value < 0)) {
      unknown += leads;
      continue;
    }
    // Aggregate manual entries don't identify a current sales stage for each lead.
    for (const key of Object.keys(counts)) counts[key] += stages[key] ?? 0;
    unknown += leads - assigned;
  }
  return { counts, total, sampleLeads, unknown };
}
const stack = [
  [
    "UTM naming convention on every ad and link",
    "Standard: source / medium / campaign / content. Without it, nothing can be tied to patients.",
  ],
  ["Meta Pixel on manovaidya.org", "Needed for retargeting and conversion events."],
  [
    "Meta Conversions API sending Qualified, Appointment and Patient events",
    "Teaches Meta to find parents who become patients, not just who fill a form.",
  ],
  [
    "GA4 with key events (form, call click, WhatsApp click, assessment)",
    "Shows which pages and sources create enquiries.",
  ],
  ["Google Search Console verified and sitemap submitted", "Fixes the indexing problem and shows real search data."],
  ["Google Business Profile tracked (calls, directions, website clicks)", "Local lead source."],
  ["Call and WhatsApp click tracking on the website", "Calls and chats are the main conversion."],
  ["Lead source, campaign, ad and creative saved on every CRM lead", "Lets us report cost per patient by creative."],
  [
    "Lead quality tag at first call: Qualified, Fake, Wrong number, Not interested, Out of area",
    'Defines "qualified" the same way for everyone.',
  ],
  ["Automatic daily report to Marketing Head (10:30 AM)", "Removes the need to chase people."],
];
// Positions of the original seven checks in the expanded stack.
const legacyOrder = [0, 1, 2, 3, 4, 6, 7];
export async function initializeTracking() {
  const items = await TrackingItem.find().lean();
  const legacy = items.filter((r) => TRACKING_CHECKLIST.includes(r.text) && r.why === undefined);
  if (items.length && !legacy.length) return;
  const writes = stack.map(([text, why], order) => {
    const old = legacy.find((r) => legacyOrder[TRACKING_CHECKLIST.indexOf(r.text)] === order);
    if (old) return { updateOne: { filter: { _id: old._id }, update: { $set: { text, why, order } } } };
    return { updateOne: { filter: { text }, update: { $setOnInsert: { text, why, order } }, upsert: true } };
  });
  await TrackingItem.bulkWrite(writes);
}

export function parseStack(value) {
  if (typeof value !== "string") return null;
  const lines = value
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);
  if (!lines.length || lines.length > 200) return null;
  const items = lines.map((line, order) => {
    const [name, ...rest] = line.split("|");
    return { text: name.trim(), why: rest.join("|").trim(), order };
  });
  if (
    items.some((r) => !r.text || r.text.length > 500 || r.why.length > 2000) ||
    new Set(items.map((r) => r.text)).size !== items.length
  )
    return null;
  return items;
}

export function stackVersion(items) {
  return items.map((r) => [r._id, r.updatedAt?.getTime()]).join("|");
}

export async function replaceStack(before, rows, updatedBy) {
  const old = new Map(before.map((r) => [r.text, r]));
  const writes = rows.map((row) => {
    const item = old.get(row.text);
    old.delete(row.text);
    return item
      ? { updateOne: { filter: { _id: item._id }, update: { $set: { ...row, updatedBy } } } }
      : { insertOne: { document: { ...row, updatedBy } } };
  });
  if (old.size) writes.push({ deleteMany: { filter: { _id: { $in: [...old.values()].map((r) => r._id) } } } });
  await TrackingItem.bulkWrite(writes);
  return TrackingItem.find().sort("order _id").lean();
}
