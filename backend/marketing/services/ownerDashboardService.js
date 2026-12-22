import { HubPlatform, mergePlatforms } from "../models/HubPlatform.js";
import AuditLog from "../models/AuditLog.js";
import ContentItem from "../models/ContentItem.js";
import TaskCheck from "../models/TaskCheck.js";
import TaskTemplate from "../models/TaskTemplate.js";
import Testimonial from "../models/Testimonial.js";
import TrackingItem from "../models/TrackingItem.js";
import { addDays, mondayOf, periodKey, todayIST } from "../utils/dates.js";
import { autoVal } from "./kpiService.js";
import { getSettings } from "./settingsService.js";

export function platformScores(templates, checks, today, platforms = mergePlatforms([])) {
  const done = new Set(checks.filter(c => c.verification !== "fail").map(c => c.template + "|" + c.periodKey));
  function tally(platform, frequency) {
    const list = templates.filter(t => t.platform === platform && t.frequency === frequency);
    const key = periodKey(frequency, today);
    return { total: list.length, done: list.filter(t => done.has(t._id + "|" + key)).length };
  }
  return platforms.map(({ key, name }) => ({ key, name, day: tally(key, "d"), week: tally(key, "w") }));
}

export async function ownerOperations(showCalendar) {
  const today = todayIST();
  const [settings, templates, checks, calendar, ready, tracking, completed, discipline, videos, consent, demo, platforms] = await Promise.all([
    getSettings(),
    TaskTemplate.find({ active: true, source: "platform" }).select("frequency platform").lean(),
    TaskCheck.find({ periodKey: { $in: [periodKey("d", today), periodKey("w", today)] } }).select("template periodKey verification").lean(),
    showCalendar ? ContentItem.find({ postDate: { $gte: today }, stage: { $ne: "done" } })
      .sort("postDate _id").limit(7).select("title postDate format platform stage").lean() : [],
    ContentItem.countDocuments({ postDate: { $gte: today, $lte: addDays(today, 6) }, stage: { $in: ["sched", "posted", "done"] } }),
    TrackingItem.countDocuments(),
    TrackingItem.countDocuments({ done: true }),
    autoVal("team_chk", { from: mondayOf(today), to: today }),
    Testimonial.countDocuments({ type: /video/i, consent: "Yes" }),
    Testimonial.countDocuments({ consent: "Verify" }),
    AuditLog.exists({ entity: "demo", entityId: "first-visit" }),
    HubPlatform.find().select("key name").sort("createdAt").lean(),
  ]);
  const { indexedPages, sitemapPages, proofPatients, proofReviews, proofRating, proofMedia, proofCases } = settings;
  return {
    platforms: platformScores(templates, checks, today, mergePlatforms(platforms)), calendar, ready, tracking, completed, discipline,
    indexedPages, sitemapPages, consent, demo: !!demo,
    proof: { patients: proofPatients, reviews: proofReviews, rating: proofRating, videos, media: proofMedia, cases: proofCases },
  };
}
