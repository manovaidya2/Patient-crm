// Reference data taken from the prototype (Marketing module v24) and the build specification.

export const CHANNELS = [
  ["meta", "Meta Ads"],
  ["google", "Google Ads"],
  ["seo", "SEO & Google organic"],
  ["social", "Social organic"],
  ["ref", "Referral & partners"],
  ["events", "Seminars & events"],
];
export const CHANNEL_KEYS = CHANNELS.map((c) => c[0]);

export const FUNNEL = ["Awareness", "Consideration", "Engagement", "Decision", "Retention"];
export const PILLARS = [
  ["Education", 25], ["Parent guidance", 20], ["Neuro-Ayurveda explained", 15], ["Patient stories", 15],
  ["Doctor authority", 10], ["Myths vs facts", 10], ["Behind the clinic", 5],
];
export const FORMATS = ["reel", "carousel", "youtube", "blog", "post", "whatsapp", "story", "gbp"];
export const FORMAT_LABEL = {
  reel: "Reel / Short", carousel: "Carousel", youtube: "YouTube long video", blog: "Blog article",
  post: "Post", whatsapp: "WhatsApp broadcast", story: "Story", gbp: "Google Business post",
};
// §8.4 format lengths (words)
export const FORMAT_WORDS = {
  reel: [80, 150], carousel: [120, 260], youtube: [800, 1600], blog: [1000, 1800],
  post: [40, 120], whatsapp: [30, 90], story: [30, 120], gbp: [40, 120],
};

// §4.4 segments
export const SEGMENTS = [
  { code: "S4", name: "Tried everything", who: "Parents aged child 4 to 12, years of therapy, diets, supplements; money and trust spent.", priority: "Largest" },
  { code: "S3", name: "Therapy plateau", who: "One to three years into therapy with slow progress.", priority: "Large" },
  { code: "S2", name: "Newly diagnosed", who: "Diagnosis in the last few months; told only therapy.", priority: "Medium" },
  { code: "S1", name: "Noticing signs", who: "Child 1.5 to 4, late speech, little eye contact; usually no diagnosis.", priority: "Medium" },
  { code: "S5", name: "ADHD / school concerns", who: "Child 5 to 12 with attention or school complaints.", priority: "Small" },
];

export const FIVE_PILLARS = ["Brain Nourishment", "Gut Response", "Neural Network", "Sensory Integration", "Behaviour Guidance"];
export const CLINIC_CONTEXT =
  "Manovaidya is a Neuro-Ayurveda child development and mental health clinic in Noida, serving families across India online. " +
  "Main message: growth that starts from within: a structured, doctor-led Neuro-Ayurveda Development System with five pillars " +
  "(Brain Nourishment, Gut Response, Neural Network, Sensory Integration, Behaviour Guidance), phase goals, a monthly review and parent hand-holding, " +
  "offered alongside therapy. Rules: never claim a cure, guarantee, result timeline, permanent results or before/after; never say stop therapy; " +
  "never tell the viewer their child has a condition; use gentle, parent-friendly Hinglish or English.";

// §8.7 claim scanner (CFG: Head can extend with Medical's agreement)
export const CLAIM_RULES = [
  { pattern: "\\b(cure|cured|curing|curable)\\b", severity: "block", reason: "No cure claims.", label: "cure, cured, curing, curable" },
  { pattern: "\\b(guarantee[sd]?|definitely|surely)\\b|100\\s?%", severity: "block", reason: "No guarantees.", label: "guarantee, 100%, definitely, surely" },
  { pattern: "\\b(reverse[sd]?|recover fully|completely normal|permanent(ly)?)\\b", severity: "block", reason: "No reversal or full recovery claims.", label: "reverse, recover fully, completely normal, permanent" },
  { pattern: "\\bin\\s+\\d+\\s*(day|days|week|weeks|month|months)\\b", severity: "block", reason: "No result timelines; say phase goals reviewed every month.", label: "in N days / weeks / months" },
  { pattern: "\\b(miracle|magic(al)?)\\b", severity: "block", reason: "Avoid.", label: "miracle, magic" },
  { pattern: "your child has (autism|adhd)|does your child have (autism|adhd)|is your child autistic", severity: "block", context: "ad", reason: "Platform policy: do not state or imply the viewer's personal health attribute.", label: "your child has autism / ADHD" },
  { pattern: "stop therapy|instead of therapy|no need for therapy", severity: "block", reason: "Never tell parents to stop therapy; say \"alongside\" or \"beyond therapy alone\".", label: "stop therapy, instead of therapy" },
  { pattern: "no side effects?|completely safe", severity: "warn", reason: "Safety claims need evidence; say \"prepared under a doctor's supervision\".", label: "no side effects, completely safe" },
  { pattern: "best doctor|best clinic|number 1|no\\.?\\s?1\\b", severity: "warn", reason: "Superlatives need proof.", label: "best doctor, best clinic, number 1" },
  { pattern: "before and after|before & after|before/after", severity: "warn", reason: "Not allowed in health ads.", label: "before and after" },
];

// §7.5 content pipeline steps (key, label, deadline days before posting)
export const STEPS = [
  ["topic", "Topic", 26],
  ["kw", "Keywords and SEO", 24],
  ["script", "Script", 22],
  ["sappr", "Script approval", 19],
  ["shoot", "Shoot", 13],
  ["make", "Make video", 12],
  ["design", "Design", 10],
  ["edit", "Edit", 8],
  ["final", "Final approval", 5],
  ["sched", "Schedule", 2],
  ["posted", "Posted", 0],
];
export const ROUTES = {
  doctor: ["topic", "kw", "script", "sappr", "shoot", "edit", "final", "sched", "posted"],
  faceless: ["topic", "kw", "script", "sappr", "make", "final", "sched", "posted"],
  design: ["topic", "kw", "script", "sappr", "design", "final", "sched", "posted"],
  text: ["topic", "kw", "script", "sappr", "sched", "posted"],
  repurpose: ["topic", "kw", "edit", "final", "sched", "posted"],
};
export const PRODUCTION_TYPES = [
  ["doctor", "Doctor shoot"], ["faceless", "Faceless video"], ["design", "Design"], ["text", "Text"], ["repurpose", "Repurpose"],
];

// §4.11 marketing settings defaults (CFG Owner and Head)
export const DEFAULT_SETTINGS = {
  targetQualPerDay: 60,
  finalQualPerDay: 200,
  channelMix: { meta: 85, google: 5, seo: 2, social: 3, ref: 3, events: 2 },
  targetCpql: 350,
  targetCpl: 160,
  targetQualRate: 45,
  totalDailyBudget: 6000,
  metaShareCap: 70,
  budgetApprovalLimit: 20000,
  verifyPct: 20,
  burstCount: 5,
  burstWindowSec: 180,
  eodDueTime: "19:30",
  editorSeparate: false,
  stepDays: Object.fromEntries(STEPS.map((s) => [s[0], s[2]])),
  fastLaneDays: 1,
  fastLaneMaxPct: 20,
  readyTargetPct: 90,
  dailyCapacity: { video: 4, editor: 5 },
  workUnits: { editReel: 1, editLong: 3, carouselDesign: 1, shootPiece: 0.3 },
  siteAuthority: 10,
  sitemapPages: 69,
  indexedPages: 0,
  organicRates: { enquiryToQualified: 30, visitToEnquiry: 5, reachToVisit: 2.5, avgReachPerPost: 3000 },
  monthlyQualGoalOrganic: 300,
  platformShare: { ig: 40, yt: 25, fb: 15, wa: 10, web: 10 },
  aiMonthlyCapUsd: 50,
  aiMode: "writer_finishes",
  weeklyWriterTarget: 10,
  rates: { appointment: 20, showUp: 70, buy: 40 },
  counsellors: 4,
  startDate: "",
};

export const TRACKING_CHECKLIST = [
  "UTM rule in use on every ad and link",
  "Meta Pixel on the website",
  "Conversions API sending Qualified, Appointment and Patient",
  "GA4 key events (form, call click, WhatsApp click, assessment)",
  "Search Console verified",
  "Call tracking",
  "Lead source field mandatory in the CRM",
];

// Platform checklist tasks (source 1). [frequency, text, owner role, proof, autoRule]
const T = (f, text, role, proof = "tick", auto = null) => ({ f, text, role, proof, auto });
export const PLATFORMS = [
  { key: "ig", name: "Instagram", owner: "social", content: true, tasks: [
    T("d", "Post or schedule today's planned item (check Content Production)", "social", "link"),
    T("d", "Reply to comments and DMs within 2 hours; log every enquiry with source tag", "social", "number"),
    T("d", "Post 3 stories (tip, behind the clinic, poll or question)", "social"),
    T("d", "Move genuine enquiries to WhatsApp / CRM with UTM source \"ig\"", "social"),
    T("w", "Review top 3 and bottom 3 reels: hook, retention, saves", "social", "note"),
    T("w", "Plan next week's 5 reels with scripts and hooks", "head"),
    T("w", "Send 3 collab or creator outreach messages", "social", "note"),
    T("w", "Note new Instagram features or formats in the Updates log", "social", "note"),
    T("m", "Profile audit: bio promise, link, highlights, pinned posts", "social", "note"),
    T("m", "Content pillar mix review against targets", "head"),
    T("m", "Scan 5 competitor or reference accounts; log ideas", "social", "keywords"),
    T("m", "Update strategy list: keep, drop or test", "head", "note"),
  ]},
  { key: "fb", name: "Facebook", owner: "social", content: true, tasks: [
    T("d", "Publish or schedule today's post via Meta Business Suite", "social", "link"),
    T("d", "Reply to all Messenger messages and comments", "social"),
    T("d", "Answer 2 questions in relevant parent groups (value first)", "social", "link"),
    T("w", "Review page insights: reach, best posts, messages", "social", "note"),
    T("w", "Create the next event or Live announcement", "head"),
    T("w", "Join or review 2 new parent groups", "social", "keywords"),
    T("m", "Page audit: info, hours, button, pinned post", "social", "note"),
    T("m", "Compare Facebook vs Instagram lead quality", "analyst", "note"),
    T("m", "Review ad audiences saved from page engagement", "perf", "note"),
  ]},
  { key: "yt", name: "YouTube", owner: "video", content: true, tasks: [
    T("d", "Reply to new comments (first hour matters)", "social"),
    T("d", "Check today's Short or video scheduled", "video"),
    T("w", "Publish 1 long video with title, thumbnail, chapters, end screen", "video", "link"),
    T("w", "Publish 4 Shorts cut from the long video", "video", "link"),
    T("w", "Review top videos: click-through rate, average view duration", "analyst", "note"),
    T("w", "Script next week's video with the doctor", "video", "link"),
    T("m", "Playlist and channel page audit", "video", "note"),
    T("m", "Refresh titles and thumbnails of 3 older low-CTR videos", "seo", "keywords"),
    T("m", "Keyword research for next month's 4 topics", "seo", "keywords"),
  ]},
  { key: "wa", name: "WhatsApp", owner: "head", content: true, tasks: [
    T("d", "Check unanswered chats; respond within 5 minutes in working hours", "social"),
    T("d", "Confirm automation messages sent today (no failures)", "analyst"),
    T("w", "Send channel posts (3) and one segmented broadcast", "head"),
    T("w", "Review template performance: delivered, read, replied", "analyst", "note"),
    T("w", "Re-engage 50 leads from Long Term Nurturing", "head", "number"),
    T("m", "Audit templates and opt-out handling", "head", "note"),
    T("m", "Clean lists: remove invalid and opted-out numbers", "analyst", "number"),
    T("m", "Submit new templates for approval", "head"),
  ]},
  { key: "gbp", name: "Google Business Profile", owner: "seo", content: true, tasks: [
    T("d", "Reply to new reviews and questions", "social"),
    T("w", "Publish 2 posts (tip + booking call-to-action)", "social", "link"),
    T("w", "Upload 3 new photos or a short video", "social"),
    T("w", "Check insights: searches, calls, directions", "analyst", "number"),
    T("m", "Verify name, address, phone, hours (closed Wednesday) match the website", "seo"),
    T("m", "Update services and products", "seo"),
    T("m", "Check for suspicious edits or duplicate listings", "seo", "note"),
  ]},
  { key: "web", name: "Website & Blog", owner: "seo", content: true, tasks: [
    T("d", "Check Search Console for errors and new impressions", "seo", "number"),
    T("w", "Publish 2 blog posts (brief, draft, medical review, publish)", "seo", "link"),
    T("w", "Add internal links and FAQ schema to new posts", "seo"),
    T("w", "Check form, WhatsApp button and phone link work", "analyst"),
    T("w", "Request indexing for new or updated pages", "seo", "link"),
    T("m", "Technical audit: speed, mobile, broken links, schema", "seo", "note"),
    T("m", "Refresh 3 older posts and pages", "seo", "link"),
    T("m", "Backlink outreach: 5 targets (directories, media, parenting sites)", "seo", "keywords"),
    T("m", "Review keyword rankings and update targets", "seo", "note"),
  ]},
  { key: "meta", name: "Meta Ads", owner: "perf", content: false, tasks: [
    T("d", "Check spend, leads and cost by campaign against the daily pace", "perf", "number"),
    T("d", "Pause or fix anything over 2x the target cost for 3 days", "perf", "note"),
    T("d", "Confirm yesterday's numbers in Tracking & Lead Quality", "analyst", "tick", "data"),
    T("w", "Launch 3 new creatives; retire 3 tired ones", "perf", "link"),
    T("w", "Review lead quality by campaign with the sales team", "perf", "note"),
    T("w", "Review audience overlap and frequency", "perf", "note"),
    T("m", "Full account audit: structure, pixel, events, policies", "perf", "note"),
    T("m", "Budget reallocation across segments", "head", "note"),
    T("m", "Policy and claim review of all live ads", "med"),
  ]},
  { key: "gads", name: "Google Ads", owner: "perf", content: false, tasks: [
    T("d", "Check spend, clicks and conversions", "perf", "number"),
    T("w", "Search terms report: add negatives, add winners", "perf", "keywords"),
    T("w", "Review landing page conversion rate per campaign", "perf", "note"),
    T("m", "Keyword and bid strategy review", "perf", "note"),
    T("m", "Ad copy tests and policy check", "med"),
    T("m", "Conversion tracking audit (calls, WhatsApp, form)", "analyst", "note"),
  ]},
  { key: "rep", name: "Reviews & Directories", owner: "head", content: false, tasks: [
    T("d", "Respond to new reviews", "social"),
    T("w", "Send review requests to parents at milestones (target 30)", "head", "number"),
    T("w", "Add new testimonials with consent to the Trust library", "head"),
    T("m", "Directory listings audit (name, address, phone, hours)", "seo", "note"),
    T("m", "Pick 4 best testimonials for next month's content", "head"),
    T("m", "Report review count and rating", "analyst", "number"),
  ]},
];

// Recurring role tasks (source 2): prototype rhythm + rows marked ADDED in the spec.
export const RECURRING_TASKS = [
  // Owner rhythm
  { group: "Owner rhythm", ...T("d", "Look at the Owner Dashboard: qualified leads vs target (2 min)", "owner") },
  { group: "Owner rhythm", ...T("d", "Read the red flags list and assign each to a person", "owner") },
  { group: "Owner rhythm", ...T("w", "Weekly review: leads, cost per patient, channel mix, experiments (30 min)", "owner") },
  { group: "Owner rhythm", ...T("w", "Approve next week's content calendar", "owner") },
  { group: "Owner rhythm", ...T("m", "Monthly strategy review: segments, budgets, hiring, partnerships", "owner") },
  { group: "Owner rhythm", ...T("m", "Review brand proof: patient count, reviews, media, outcomes", "owner") },
  // Marketing Head
  { group: "Head rhythm", ...T("d", "Look at the Owner Dashboard: qualified leads vs target, CPQL, red flags", "head") },
  { group: "Head rhythm", ...T("d", "Overdue check across roles; write tomorrow's priority", "head") },
  { group: "Content & ads rhythm", ...T("w", "Weekly ad review and decisions with the Performance Marketer; approve new playbook rules", "head", "note") },
  { group: "Head rhythm", ...T("w", "Review each role's scorecard and give feedback", "head", "note") },
  { group: "Head rhythm", ...T("m", "Strategy meeting: theme, focus, goals, campaigns; set platform targets (days 1 to 2)", "head", "note") },
  // Performance Marketer
  { group: "Research & ideas", ...T("d", "Competitor and platform research (15 minutes): add one finding to the research log", "perf", "note") },
  { group: "Content & ads rhythm", ...T("w", "Write next week's ad test briefs (3 to 5), one variable each, with hypothesis (Tuesday)", "perf", "number") },
  // SEO daily (auto rules)
  { group: "SEO daily", ...T("d", "Add 3 new keywords to the keyword bank", "seo", "tick", "kw3") },
  { group: "SEO daily", ...T("d", "Review 1 page", "seo", "tick", "page1") },
  { group: "SEO daily", ...T("d", "2 Google Business actions", "seo", "tick", "gbp2") },
  { group: "SEO daily", ...T("d", "2 backlinks or citations", "seo", "tick", "links2") },
  { group: "SEO daily", ...T("w", "Weekly SEO report: add wins, problems and next focus (Friday)", "seo", "note") },
  // Social
  { group: "Content & ads rhythm", ...T("d", "Audience insights from comments and DMs; results of pieces posted 7 days ago", "social", "number") },
  // Content production queue (auto) for production roles
  ...["writer", "seo", "social", "video", "editor", "perf"].map((r) => ({ group: "Content production queue", ...T("d", "Content production queue: nothing overdue", r, "tick", "cp_no_overdue") })),
  // Writer
  { group: "Content writer", ...T("d", "Write or finish today's scripts and captions", "writer") },
  { group: "Content writer", ...T("d", "Meet today's writing targets", "writer", "tick", "writing_targets") },
  { group: "Content writer", ...T("d", "Run each script through the Claim checker", "writer") },
  { group: "Content writer", ...T("d", "Add at least 2 raw ideas to the Idea bank", "writer", "tick", "ideas2") },
  { group: "Content writer", ...T("d", "Trend scan (15 minutes): add 4 hooks to the library and 1 reference to the swipe file", "writer", "note") },
  { group: "Content writer", ...T("w", "Weekly brainstorm: 20 raw ideas, 10 scored, 8 chosen", "writer", "number") },
  { group: "Content writer", ...T("w", "Write 2 blog drafts", "writer", "link") },
  { group: "Content writer", ...T("w", "Repurpose the best idea into 8 assets", "writer", "note") },
  { group: "Content writer", ...T("m", "Prepare next month's content briefs", "writer") },
  { group: "Content writer", ...T("m", "Review top and bottom content of the month with the head", "writer", "note") },
  // Video
  { group: "Video rhythm", ...T("w", "Book the shoot batch with the doctor: about 2 sessions of 90 minutes, 6 to 8 pieces each", "video") },
  { group: "Research & ideas", ...T("w", "Research: 3 editing styles, 2 hooks; add 1 idea", "video", "note") },
  { group: "Research & ideas", ...T("w", "Research: 3 editing styles, 2 hooks; add 1 idea", "editor", "note") },
  // Partnerships (all ADDED)
  { group: "Partnerships", ...T("d", "Follow up partners whose next step is due today", "partner", "note") },
  { group: "Partnerships", ...T("d", "Contact new potential partners (schools, therapists, paediatricians, parent groups)", "partner") },
  { group: "Partnerships", ...T("d", "Thank partners for referrals received; record outcomes", "partner", "note") },
  { group: "Partnerships", ...T("w", "Contact at least 5 new partners; review the pipeline with the Head", "partner", "number") },
  { group: "Partnerships", ...T("w", "Event preparation checklist", "partner") },
  { group: "Partnerships", ...T("m", "Plan the month's event; review results and cost per patient", "partner", "note") },
  // Analyst
  { group: "Analyst rhythm", ...T("d", "Check the data-quality list: unattributed leads, spend with no leads, jumps over 50%", "analyst", "note") },
  { group: "Analyst rhythm", ...T("d", "Check integration job health; acknowledge failed or stale jobs", "analyst") },
  { group: "Analyst rhythm", ...T("w", "Send the weekly marketing report to the Head and Owner", "analyst", "link") },
  // Medical
  { group: "Research & ideas", ...T("w", "Add 3 topics parents asked in consultations", "med", "keywords") },
];

// Base Platform Playbook rules per step (CFG). Required rules block step completion.
export const PLAYBOOK_RULES = [
  { platform: "all", step: "script", text: "Hook in the first line, under 12 words", required: true },
  { platform: "all", step: "script", text: "One call to action only", required: true },
  { platform: "all", step: "script", text: "Claim checker run: no risky words", required: true },
  { platform: "ig", step: "kw", text: "3 to 5 hashtags chosen", required: true },
  { platform: "yt", step: "kw", text: "Search title under 60 characters", required: true },
  { platform: "web", step: "kw", text: "Search title under 60 characters", required: true },
  { platform: "all", step: "edit", text: "Captions burned in", required: true },
  { platform: "all", step: "edit", text: "4:5 and 9:16 versions exported", required: false },
  { platform: "yt", step: "edit", text: "Thumbnails A and B ready", required: true },
  { platform: "all", step: "design", text: "Alt text written", required: true },
  { platform: "all", step: "sched", text: "Caption first line contains the keyword", required: true },
  { platform: "all", step: "sched", text: "Cover chosen", required: true },
  { platform: "ig", step: "sched", text: "Best posting time chosen", required: false },
  { platform: "ig", step: "sched", text: "Collaborators added where relevant", required: false },
  { platform: "all", step: "shoot", text: "Shot list and hook takes recorded", required: true },
];
