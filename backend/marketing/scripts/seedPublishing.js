import "../config/loadEnv.js";
import mongoose from "mongoose";
import { records } from "../models/Publishing.js";
import ContentItem from "../models/ContentItem.js";
import Setting from "../models/Setting.js";
import Keyword from "../models/Keyword.js";
import SeoItem from "../models/SeoItem.js";
import { keywordScore, timeToRank, classifyQuery } from "../services/seoRules.js";
import { getSettings } from "../services/settingsService.js";
import { computeDeadlines, routeFor } from "../services/pipelineService.js";
import { todayIST, addDays, mondayOf, nextMonth } from "../utils/dates.js";

if (process.env.NODE_ENV !== "development") throw Error("Use the development database for sample records.");
const today = todayIST(),
  week = mondayOf(today);
const stories = [
    ["Dr. Garg guest article: early signs parents often miss", "Guest article"],
    ["Podcast pitch: Ayurveda and child development", "Podcast"],
    ["World Mental Health Day note (10 Oct)", "Awareness-day note"],
  ],
  angles = [
    [
      "Why Neuro-Ayurveda: how brain, gut and sleep connect in children",
      "Dr. Ankush Garg",
      "Doctor explainer, 5 pillars, process",
    ],
    [
      "A structured, measurable plan: what progress tracking looks like for families",
      "Dr. Ankush Garg",
      "Anonymised tracking sheet, consented parent voice",
    ],
    [
      "Ayurveda-led mental health is an open category in India",
      "Founder",
      "Category facts and clinic experience (7+ years)",
    ],
    ["What parents should ask before choosing any developmental programme", "Dr. Ankush Garg", "Checklist"],
  ];
const content = [
  [
    -6,
    "5 early signs of autism parents often miss (age 1 to 3)",
    "ig",
    "Reel",
    "Education",
    "Awareness",
    "Posted",
    "social",
  ],
  [
    -4,
    "Autism or speech delay? How to tell the difference",
    "ig",
    "Carousel",
    "Education",
    "Awareness",
    "Posted",
    "social",
  ],
  [
    -2,
    "Dr. Garg: Neuro-Ayurveda in 60 seconds",
    "ig",
    "Reel",
    "Neuro-Ayurveda explained",
    "Consideration",
    "Posted",
    "video",
  ],
  [
    -1,
    "Gut and brain: why tummy troubles affect behaviour",
    "fb",
    "Post",
    "Neuro-Ayurveda explained",
    "Awareness",
    "Posted",
    "social",
  ],
  [
    0,
    "GBP post: how to book a consultation",
    "gbp",
    "GBP post",
    "Behind the clinic",
    "Decision",
    "Scheduled",
    "social",
  ],
  [
    "2026-10-10",
    "World Mental Health Day: 3 signs a family needs support",
    "ig",
    "Reel",
    "Education",
    "Awareness",
    "Approval",
    "head",
  ],
  [
    2,
    "Does my child have ADHD? A simple home checklist",
    "yt",
    "Long video",
    "Education",
    "Consideration",
    "Shoot",
    "video",
  ],
  [2, "Myth: autism is caused by parenting", "ig", "Short", "Myths vs facts", "Awareness", "Scripted", "social"],
  [
    3,
    "What happens in the first consultation (walkthrough)",
    "ig",
    "Reel",
    "Behind the clinic",
    "Decision",
    "Edit",
    "video",
  ],
  [
    3,
    "How to discipline a child with autism: a gentle guide",
    "yt",
    "Long video",
    "Parent guidance",
    "Consideration",
    "Scripted",
    "video",
  ],
  [
    4,
    "Free assessment: how it works in 3 steps",
    "wa",
    "WhatsApp broadcast",
    "Behind the clinic",
    "Decision",
    "Scripted",
    "head",
  ],
  [
    5,
    "Parent story: first words after 4 months (needs consent)",
    "ig",
    "Reel",
    "Patient stories",
    "Consideration",
    "Idea",
    "head",
  ],
  [5, "ADHD in girls: what parents miss", "web", "Blog", "Education", "Awareness", "Idea", "seo"],
  [6, "Postpartum mood: when to ask for help", "ig", "Carousel", "Education", "Awareness", "Idea", "social"],
  [7, "Home routine for better sleep in children", "fb", "Post", "Parent guidance", "Engagement", "Idea", "social"],
  [8, "Anxiety vs stress: the difference", "ig", "Reel", "Education", "Awareness", "Idea", "social"],
  [9, "Live Q&A with Dr. Garg: parents ask anything", "ig", "Live", "Doctor authority", "Engagement", "Idea", "head"],
  [
    10,
    "Teen exam stress: 5 signs parents notice late",
    "ig",
    "Carousel",
    "Parent guidance",
    "Awareness",
    "Idea",
    "social",
  ],
  [
    12,
    "Pillar blog: the 5 pillars of Neuro-Ayurveda for parents",
    "web",
    "Blog",
    "Neuro-Ayurveda explained",
    "Consideration",
    "Idea",
    "seo",
  ],
  [
    "2026-11-05",
    "Diwali with a sensory-sensitive child: simple tips",
    "ig",
    "Reel",
    "Parent guidance",
    "Engagement",
    "Idea",
    "social",
  ],
  [
    "2026-11-14",
    "Children's Day: what every child needs from us",
    "ig",
    "Post",
    "Behind the clinic",
    "Awareness",
    "Idea",
    "head",
  ],
];
const keywords = [
  ["autism treatment in noida", "Local: Noida & NCR", "Local", 390, 18, 3],
  ["autism doctor in noida", "Local: Noida & NCR", "Local", 260, 15, 3],
  ["child development clinic noida", "Local: Noida & NCR", "Local", 170, 12, 3],
  ["adhd treatment in noida", "Local: Noida & NCR", "Local", 140, 14, 3],
  ["speech delay doctor noida", "Local: Noida & NCR", "Local", 110, 10, 3],
  ["autism treatment delhi ncr", "Local: Noida & NCR", "Local", 320, 30, 3],
  ["ayurvedic treatment for autism", "Ayurveda & neurodevelopment", "Commercial", 1300, 28, 3],
  ["ayurveda for autism child", "Ayurveda & neurodevelopment", "Commercial", 480, 22, 3],
  ["ayurvedic medicine for adhd", "Ayurveda & neurodevelopment", "Commercial", 720, 25, 3],
  ["ayurveda for speech delay", "Ayurveda & neurodevelopment", "Commercial", 320, 15, 3],
  ["neuro ayurveda", "Ayurveda & neurodevelopment", "Info", 90, 5, 3],
  ["gut brain connection autism", "Ayurveda & neurodevelopment", "Info", 590, 32, 2],
  ["autism treatment in india", "Autism", "Commercial", 2400, 45, 3],
  ["early signs of autism in toddlers", "Autism", "Info", 3600, 38, 2],
  ["autism symptoms in 2 year old", "Autism", "Info", 2900, 35, 2],
  ["is autism curable", "Autism", "Info", 1900, 40, 1],
  ["how to improve eye contact in autism", "Autism", "Info", 880, 20, 2],
  ["autism and picky eating", "Autism", "Info", 720, 18, 2],
  ["sensory issues in autism", "Autism", "Info", 1000, 26, 2],
  ["meltdown vs tantrum", "Autism", "Info", 1600, 24, 2],
  ["adhd symptoms in child", "ADHD", "Info", 4400, 42, 2],
  ["how to improve focus in child with adhd", "ADHD", "Info", 1300, 22, 2],
  ["adhd diet for child", "ADHD", "Info", 880, 25, 2],
  ["adhd treatment without medicine", "ADHD", "Commercial", 590, 24, 3],
  ["speech delay in 3 year old", "Speech delay", "Info", 2400, 30, 2],
  ["speech therapy at home for 3 year old", "Speech delay", "Info", 1000, 20, 2],
  ["late talker vs speech delay", "Speech delay", "Info", 480, 14, 2],
  ["screen time and speech delay", "Speech delay", "Info", 720, 16, 2],
  ["child development milestones chart", "Child development", "Info", 6600, 48, 1],
  ["developmental delay in child", "Child development", "Info", 1900, 33, 2],
  ["when to worry about child development", "Child development", "Info", 390, 12, 2],
  ["what to do after autism diagnosis", "Parent guidance", "Info", 590, 12, 3],
  ["how to manage autistic child at home", "Parent guidance", "Info", 1300, 18, 2],
  ["therapy not working for autism", "Parent guidance", "Info", 210, 8, 3],
  ["questions to ask before autism treatment", "Parent guidance", "Info", 110, 6, 3],
  ["autism parent stress", "Parent guidance", "Info", 480, 15, 2],
];
const queries = [
  ["autism treatment in noida", 38, 620, 11.4],
  ["ayurvedic treatment for autism", 22, 1900, 9.2],
  ["ayurveda autism", 9, 700, 14.1],
  ["early signs of autism in toddlers", 31, 2400, 8.6],
  ["autism signs 2 year old", 6, 1100, 17.8],
  ["speech delay 3 year old", 18, 950, 12.3],
  ["manovaidya", 140, 410, 1.2],
  ["dr ankush garg", 61, 190, 1.4],
  ["child development clinic near me", 4, 880, 24.5],
  ["autism doctor noida", 12, 240, 7.1],
  ["what to do after autism diagnosis", 9, 300, 6.4],
  ["gut and autism", 2, 420, 19.7],
  ["adhd treatment without medicine", 3, 510, 21.3],
  ["autism treatment india", 9, 1150, 4.6],
];
const links = [
  ["Justdial", "Citation", "Live"],
  ["Practo doctor profile", "Doctor profile", "Live"],
  ["Sulekha", "Citation", "Live"],
  ["IndiaMART healthcare listing", "Citation", "Planned"],
  ["Lybrate doctor profile", "Doctor profile", "Planned"],
  ["Parenting blog guest post", "Guest post", "Outreach sent"],
  ["Local Noida news feature", "PR", "Planned"],
  ["Podcast: parenting special needs", "Podcast", "Outreach sent"],
  ["School partner resource page", "Partner", "Planned"],
  ["Ayurveda association directory", "Directory", "Planned"],
];

let seed = 77;
function random() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const social = [];
for (const [pl, f0] of [
  ["Instagram", 8200],
  ["Facebook", 5400],
  ["YouTube", 1900],
]) {
  let fol = f0;
  for (let w = 4; w >= 0; w--) {
    const org = Math.round(f0 * (0.012 + random() * 0.01)),
      paid = Math.round(f0 * (0.004 + random() * 0.004));
    fol += org + paid;
    social.push({
      d: addDays(today, -7 * w - 2),
      pl,
      fol,
      org,
      paid,
      reach: Math.round(fol * (1.4 + random())),
      eng: Math.round(fol * (0.08 + random() * 0.05)),
      clk: Math.round(40 + random() * 60),
      enq: Math.round(8 + random() * 14),
      sp: paid * 45,
    });
  }
}
async function insert(Model, rows, filter) {
  if (!rows.length) return;
  const operations = rows.map((doc, i) => {
    const row = new Model({ ...doc, createdAt: new Date(Date.now() + i), updatedAt: new Date() });
    const error = row.validateSync();
    if (error) throw error;
    return {
      updateOne: { filter: filter(doc), update: { $setOnInsert: row.toObject({ flattenMaps: true }) }, upsert: true },
    };
  });
  const result = await Model.collection.bulkWrite(operations);
  console.log(Model.modelName, result.upsertedCount, "added");
}
try {
  await mongoose.connect(process.env.MONGO_URI, {
    autoIndex: false,
    autoCreate: false,
    serverSelectionTimeoutMS: 7000,
  });
  const settings = await getSettings();
  for (const [kind, rows] of Object.entries({
    soc: social,
    prpipe: stories.map(([t, ty]) => ({ t, ty, st: "Idea", ow: "head" })),
    angle: angles.map(([t, sp, proof]) => ({ t, sp, proof, st: "Idea" })),
    lp: ["Home page", "Autism treatment page", "ADHD page", "Speech delay page", "Free assessment page"].map((pg) => ({
      pg,
      st: "Idea",
      vis: 0,
      ld: 0,
    })),
  })) {
    await insert(
      records[kind],
      rows.map((r, i) => ({ ...r, seedKey: kind + "-" + i })),
      (r) => ({ seedKey: r.seedKey }),
    );
  }
  const cadence = [
    [2, "day"],
    [3, "week"],
    [1, "week"],
    [1, "week"],
    [1, "week"],
    [2, "week"],
  ];
  await insert(
    Setting,
    [
      {
        key: "publishing_cstrat",
        data: {
          month: today.slice(0, 7),
          theme: "Understanding your child: signs, causes and the first right steps",
          goals:
            "Grow saves and shares on Instagram; rank 3 new blog articles; bring 40 qualified leads a week from content",
          segment: "Child Health: Autism, ADHD, Speech, Learning",
          status: "Approved",
          approvedBy: "Marketing Head",
          hooks: 20,
          ideas: 10,
          swipe: 5,
          ...Object.fromEntries(
            cadence.flatMap(([n, f], i) => [
              ["count" + i, n],
              ["freq" + i, f],
            ]),
          ),
        },
      },
    ],
    (r) => ({ key: r.key }),
  );
  const docs = content.map(([offset, title, platform, fmt, pillar, funnel, status], i) => {
    const postDate = typeof offset === "number" ? addDays(today, offset) : offset;
    const format =
      {
        Reel: "reel",
        Short: "reel",
        "Long video": "youtube",
        "WhatsApp broadcast": "whatsapp",
        "GBP post": "gbp",
        Live: "story",
      }[fmt] || fmt.toLowerCase();
    const productionType = ["reel", "youtube"].includes(format)
      ? "doctor"
      : ["carousel", "story"].includes(format)
        ? "design"
        : "text";
    const route = routeFor(productionType);
    const stage = {
      Posted: "done",
      Scheduled: "sched",
      Approval: "final",
      Shoot: "shoot",
      Scripted: "script",
      Edit: "edit",
      Idea: "topic",
    }[status];
    return {
      seedKey: "studio-" + i,
      title,
      postDate,
      month: postDate.slice(0, 7),
      platform,
      format,
      pillar,
      funnel,
      route,
      productionType,
      stage,
      deadlines: computeDeadlines(route, postDate, settings),
    };
  });
  await insert(ContentItem, docs, (r) => ({ $or: [{ seedKey: r.seedKey }, { title: r.title }] }));
  const month = nextMonth(today);
  if (!(await ContentItem.exists({ month, lane: "plan" }))) {
    const route = routeFor("doctor");
    await insert(
      ContentItem,
      [1, 3, 5].map((d) => {
        const postDate = month + "-0" + d;
        return {
          seedKey: "slot-" + month + "-" + d,
          postDate,
          month,
          platform: "ig",
          format: "reel",
          productionType: "doctor",
          route,
          deadlines: computeDeadlines(route, postDate, settings),
        };
      }),
      (r) => ({ seedKey: r.seedKey }),
    );
  }
  const published = [
    "autism treatment in noida",
    "ayurvedic treatment for autism",
    "early signs of autism in toddlers",
    "speech delay 3 year old",
    "what to do after autism diagnosis",
  ];
  await insert(
    Keyword,
    keywords.map(([keyword, cluster, intent, volume, difficulty, fit], i) => {
      const k = {
        keyword,
        cluster,
        intent,
        volume,
        difficulty,
        fit,
        source: "Reference sample",
        status: published.includes(keyword)
          ? "Published"
          : keyword === "meltdown vs tantrum"
            ? "Drafting"
            : keyword === "autism and picky eating"
              ? "In review"
              : "Planned",
      };
      const pos = difficulty < 20 ? 14 + ((i * 7) % 25) : 35 + ((i * 11) % 50);
      return {
        ...k,
        score: keywordScore(k),
        timeToRank: timeToRank(k, settings.siteAuthority),
        ranks:
          i % 5 === 4
            ? []
            : Array.from({ length: 6 }, (_, j) => ({
                week: addDays(week, -7 * (5 - j)),
                position: Math.max(3, Math.round(pos * 0.9 ** j)),
              })),
      };
    }),
    (r) => ({ keyword: r.keyword }),
  );
  const seo = links.map(([title, type, status], i) => ({
    kind: "backlink",
    key: "publishing-link-" + i,
    title,
    status: status.toLowerCase(),
    date: addDays(today, -i * 3),
    data: { site: title, type, sample: true },
  }));
  if (!(await SeoItem.exists({ kind: "gsc_week" }))) {
    let clicks = 0,
      impressions = 0,
      total = 0;
    for (const [query, c, n, position] of queries) {
      const row = { query, clicks: c, impressions: n, position, ctr: (c / n) * 100, sample: true };
      const cls = classifyQuery(row, { mapped: keywords.some(([k]) => k === query) });
      seo.push({
        kind: "query",
        week,
        key: week + "|" + query,
        title: query,
        status: cls?.cls || "none",
        data: { ...row, action: cls?.action },
      });
      clicks += c;
      impressions += n;
      total += position * n;
    }
    seo.push({
      kind: "gsc_week",
      week,
      key: week,
      data: { clicks, impressions, avgPosition: total / impressions, sample: true },
    });
  }
  await insert(SeoItem, seo, (r) =>
    r.kind === "backlink" ? { kind: r.kind, $or: [{ key: r.key }, { title: r.title }] } : { kind: r.kind, key: r.key },
  );
} finally {
  await mongoose.disconnect();
}
