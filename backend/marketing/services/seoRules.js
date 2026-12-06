import { wordCount } from "../utils/validators.js";

// §8.2 SEO rules.
const INTENT_W = { Local: 1.6, Commercial: 1.4, Info: 1.0 };

export const keywordScore = (k) =>
  Math.round(Math.sqrt(Number(k.volume) || 0) * (INTENT_W[k.intent] || 1) * (Number(k.fit) || 1) / (1 + (Number(k.difficulty) || 0) / 20) * 10) / 10;

export const timeToRank = (k, siteAuthority = 10) => {
  const eff = (Number(k.difficulty) || 0) - (k.intent === "Local" ? 10 : 0) - (siteAuthority - 10) / 2;
  if (eff < 12) return "1 to 3 months";
  if (eff < 25) return "3 to 6 months";
  if (eff < 40) return "6 to 9 months, at least 5 links";
  return "9 to 15 months, strong links";
};

export const expectedCtr = (pos) => {
  if (pos <= 1.5) return 28;
  if (pos <= 2.5) return 15;
  if (pos <= 3.5) return 11;
  if (pos <= 4.5) return 8;
  if (pos <= 5.5) return 7;
  if (pos <= 6.5) return 5;
  if (pos <= 7.5) return 4;
  if (pos <= 8.5) return 3;
  if (pos <= 10.5) return 2.5;
  return 1;
};

// Query opportunity classes from Search Console rows. Brand queries are excluded.
export const classifyQuery = (q, { mapped = false, brandTerms = ["manovaidya"] } = {}) => {
  const query = String(q.query || "").toLowerCase();
  if (brandTerms.some((b) => query.includes(b))) return null;
  const pos = Number(q.position) || 0;
  const imp = Number(q.impressions) || 0;
  const ctr = imp ? ((Number(q.clicks) || 0) / imp) * 100 : 0;
  if (pos > 8 && pos <= 20 && imp >= 200) return { cls: "Quick win", action: "Improve the page and add internal links to push it onto page 1." };
  if (pos <= 10 && imp >= 150 && ctr < 0.6 * expectedCtr(pos)) return { cls: "Fix the title", action: `CTR ${ctr.toFixed(1)}% is below 60% of the expected ${expectedCtr(pos)}%. Rewrite title and meta.` };
  if (imp >= 300 && !mapped) return { cls: "New article", action: "No keyword mapped: write a dedicated article." };
  if (pos > 20 && imp >= 300) return { cls: "Build authority", action: "Earn links and strengthen topical cluster." };
  return null;
};

// On-page check (publish at 85% or more).
export const onPageCheck = ({ keyword = "", title = "", meta = "", markdown = "", faqs = [], isBlog = true }, riskyFree = true) => {
  const kw = keyword.toLowerCase().trim();
  const md = String(markdown || "");
  const lower = md.toLowerCase();
  const words = wordCount(md.replace(/[#*>\-[\]()]/g, " "));
  const h1 = (md.match(/^#\s+(.+)$/m) || [])[1] || "";
  const h2s = md.match(/^##\s+.+$/gm) || [];
  const first100 = md.split(/\s+/).slice(0, 100).join(" ").toLowerCase();
  const kwCount = kw ? (lower.match(new RegExp(kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) || []).length : 0;
  const density = words ? (kwCount * Math.max(kw.split(/\s+/).length, 1)) / words * 100 : 0;
  const links = md.match(/\]\((https?:\/\/[^)]+|\/[^)]*)\)/g) || [];
  const internal = links.filter((l) => l.includes("](/") || l.includes("manovaidya")).length;
  const outside = links.length - internal;
  const sentences = md.split(/[.!?]+\s/).filter((s) => s.trim());
  const avgSentence = sentences.length ? words / sentences.length : 0;
  const checks = [
    ["Keyword in title", !!kw && title.toLowerCase().includes(kw)],
    ["Title 30 to 60 characters", title.length >= 30 && title.length <= 60],
    ["Meta description 120 to 155", meta.length >= 120 && meta.length <= 155],
    ["Keyword in H1", !!kw && h1.toLowerCase().includes(kw)],
    ["Keyword in first 100 words", !!kw && first100.includes(kw)],
    ["Keyword in one H2", !!kw && h2s.some((h) => h.toLowerCase().includes(kw))],
    ["Density 0.5 to 2%", density >= 0.5 && density <= 2],
    ["At least 1,000 words", words >= 1000],
    ["At least 5 H2 sections", h2s.length >= 5],
    ["At least 3 internal links", internal >= 3],
    ["At least 1 trusted outside source", outside >= 1],
    ["FAQ section", /^##\s+.*(faq|frequently asked)/im.test(md) || faqs.length > 0],
    ["Average sentence 20 words or fewer", avgSentence > 0 && avgSentence <= 20],
    ["No risky medical claims", riskyFree],
  ];
  if (isBlog) {
    checks.push(["Meta title under 60", title.length > 0 && title.length < 60]);
    checks.push(["Description under 155", meta.length > 0 && meta.length < 155]);
    checks.push(["3 or more FAQs", faqs.length >= 3 || (md.match(/^###\s+.+\?$/gm) || []).length >= 3]);
  }
  const passed = checks.filter((c) => c[1]).length;
  return { score: Math.round((passed / checks.length) * 100), checks: checks.map(([text, ok]) => ({ text, ok })), words, density: Math.round(density * 100) / 100 };
};

// Page review score = ticked checks ÷ 12.
export const PAGE_REVIEW_CHECKS = [
  "Title", "Meta", "H1", "Keyword in first 100 words", "Links", "Images", "Schema", "Speed 70 or more",
  "Indexed", "Doctor byline", "Call to action above the fold", "Updated within 12 months",
];
export const pageReviewScore = (checks = {}) => Math.round((PAGE_REVIEW_CHECKS.filter((c) => checks[c]).length / 12) * 100);
