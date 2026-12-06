import { FORMAT_WORDS } from "../config/seedData.js";
import { wordCount } from "../utils/validators.js";

export const HUMAN_CHECKS = [
  "Written for a tired parent",
  "No diagnosis language",
  "No promise",
  "One call to action",
  "Facts sourced",
  "Fits brand voice",
  "Different from the last ten pieces on the topic",
];

const words = (s) => new Set(String(s || "").toLowerCase().split(/\W+/).filter((w) => w.length > 2));
export const similarity = (a, b) => {
  const A = words(a);
  const B = words(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  A.forEach((w) => B.has(w) && inter++);
  return inter / Math.min(A.size, B.size);
};

const filled = (v) => String(v || "").trim().length > 0;

// §7.3 gates: what must be filled before moving past each step.
export const stepGate = (p, step) => {
  const f = p.brief?.format;
  const needKw = ["blog", "youtube"].includes(f);
  switch (step) {
    case 1:
      if (!filled(p.brief?.title) || !filled(p.brief?.goal)) return "Working title and goal are required.";
      if (needKw && !filled(p.brief?.primaryKeyword)) return "Primary keyword is required for blog and YouTube.";
      return null;
    case 2: {
      const r = p.research || {};
      if ((r.pains || []).filter(filled).length < 3) return "Add at least 3 parent pains.";
      if ((r.refs || []).filter((x) => filled(x.text) || filled(x.link)).length < 2) return "Add at least 2 references.";
      if ((r.keywords || []).filter(filled).length < 3) return "Add at least 3 keywords.";
      if ((r.facts || []).some((x) => !String(x).includes("|"))) return "Write every fact as \"fact | source\".";
      return null;
    }
    case 3:
      return filled(p.angle?.insight) && filled(p.angle?.gap) && filled(p.angle?.pov) ? null : "Insight, what others miss and our point of view are required.";
    case 4:
      if ((p.hooks || []).filter(filled).length < 5) return "Write 5 hook options.";
      return p.chosenHook >= 0 ? null : "Choose one hook.";
    case 5:
      return Object.values(p.structure || {}).filter(filled).length >= 2 ? null : "Fill the required fields of the format template.";
    case 6: {
      const min = (FORMAT_WORDS[f] || [40])[0];
      return wordCount(p.draft) >= 0.8 * min ? null : `Draft needs at least ${Math.ceil(0.8 * min)} words (80% of the ${min}-word minimum).`;
    }
    case 7:
      return (p.quality?.score || 0) >= 80 && !(p.claimIssues || []).some((i) => i.severity === "block") ? null : "Quality score must be at least 80% with no risky claim words.";
    default:
      return null;
  }
};

// §8.4 Studio quality score (submit at 80% or more). Score = ticked ÷ total.
export const qualityScore = (p, { pastTexts = [], claimOk = true } = {}) => {
  const f = p.brief?.format || "reel";
  const r = p.research || {};
  const hook = (p.hooks || [])[p.chosenHook] || "";
  const [min, max] = FORMAT_WORDS[f] || [40, 200];
  const wc = wordCount(p.draft);
  const kw = String(p.brief?.primaryKeyword || "").toLowerCase();
  const draftStart = String(p.draft || "").toLowerCase().slice(0, 300);
  const closest = Math.max(0, ...pastTexts.map((t) => similarity(`${p.brief?.title} ${hook}`, t)));
  const auto = [
    ["Research complete (3 pains, 2 references, 3 keywords)", (r.pains || []).length >= 3 && (r.refs || []).length >= 2 && (r.keywords || []).length >= 3],
    ["Angle written", filled(p.angle?.insight) && filled(p.angle?.pov)],
    ["5 hooks", (p.hooks || []).filter(filled).length >= 5],
    ["Length within the format's range", wc >= min * 0.8 && wc <= max * 1.25],
    ["A call to action present", filled(p.brief?.cta) || /book|call|whatsapp|assessment|comment|follow|dm/i.test(p.draft || "")],
    ["No risky words", claimOk],
    ["Similarity to the closest past piece under 50%", closest < 0.5],
  ];
  if (["reel", "carousel", "post"].includes(f)) auto.push(["Hook at most 12 words", wordCount(hook) > 0 && wordCount(hook) <= 12]);
  if (["blog", "youtube"].includes(f)) auto.push(["Primary keyword in title and first lines", !!kw && String(p.brief?.title || "").toLowerCase().includes(kw) && draftStart.includes(kw)]);
  if (f === "blog") {
    auto.push(["Meta limits", filled(p.meta?.title) && p.meta.title.length < 60 && filled(p.meta?.description) && p.meta.description.length <= 155]);
    auto.push(["3 FAQs", (p.meta?.faqs || []).filter(filled).length >= 3]);
  }
  const human = HUMAN_CHECKS.map((h) => [h, !!p.humanChecks?.[h]]);
  const all = [...auto, ...human];
  const score = Math.round((all.filter((c) => c[1]).length / all.length) * 100);
  return { score, auto: auto.map(([text, ok]) => ({ text, ok })), human: human.map(([text, ok]) => ({ text, ok })), words: wc, similarity: Math.round(closest * 100) };
};
