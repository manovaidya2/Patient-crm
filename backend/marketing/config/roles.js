// Roles, pages, default access matrix and landing desks (spec §3, R.2).
// Access levels: n none, v view, e edit, a approve. Order matters for comparisons.

export const LEVELS = ["n", "v", "e", "a"];
export const levelRank = (l) => Math.max(LEVELS.indexOf(l || "n"), 0);

export const ROLES = [
  ["owner", "Owner / Founder"],
  ["head", "Marketing Head"],
  ["perf", "Performance Marketer"],
  ["seo", "SEO & Content Strategist"],
  ["social", "Social & Community Manager"],
  ["video", "Video & Creative"],
  ["editor", "Video Editor"],
  ["writer", "Content Writer & Strategist"],
  ["partner", "Partnerships Executive"],
  ["analyst", "Marketing Analyst"],
  ["med", "Medical Reviewer"],
];
export const ROLE_KEYS = ROLES.map((r) => r[0]);
export const ROLE_NAME = Object.fromEntries(ROLES);
export const BOSS_ROLES = ["owner", "head"];

// Pages of the Marketing module, grouped like the prototype navigation rail.
export const NAV = [
  ["Overview", [
    ["owner", "Owner Dashboard"],
    ["rdesk", "My Desk"],
    ["home", "My Dashboard"],
    ["myday", "My Day"],
    ["perfos", "Performance OS"],
    ["score", "Scorecards"],
    ["insights", "Insights & Outcomes"],
    ["reports", "Reports"],
  ]],
  ["Lead Engine", [
    ["track", "Tracking & Lead Quality"],
    ["engine", "Lead Engine"],
    ["ads", "Paid Ads Hub"],
    ["aplan", "Ad Creative Sprint"],
    ["adeng", "Ad Engine"],
    ["budget", "Budget & ROI"],
    ["bridge", "Sales Bridge"],
    ["smx", "Lead Journey & ROI"],
  ]],
  ["Strategy", [
    ["strategy", "Strategy & Audiences"],
    ["intel", "Competitors & Market"],
    ["lab", "Ideas & Experiments"],
  ]],
  ["Content & platforms", [
    ["content", "Content Studio"],
    ["wdesk", "Writer's Desk"],
    ["cauto", "Content Autopilot"],
    ["cstrat", "Content Strategy"],
    ["cplan", "Content Plan (next month)"],
    ["cprod", "Content Production"],
    ["pplay", "Platform Playbook"],
    ["orgeng", "Organic Growth Engine"],
    ["platforms", "Platforms Hub"],
    ["social", "Social Growth"],
    ["seo", "SEO Command"],
    ["seoap", "SEO Autopilot"],
    ["trust", "Trust & Testimonials"],
    ["orm", "Reputation (ORM)"],
    ["pr", "PR Management"],
    ["growth", "Growth Loops"],
  ]],
  ["Growth partners", [["partners", "Partners & Events"]]],
  ["Operating system", [
    ["team", "Team & KPIs"],
    ["training", "Training & Feedback"],
    ["sops", "SOPs & Checklists"],
    ["approve", "Approvals & Compliance"],
    ["assets", "Assets, Tools & Learning"],
    ["tech", "IT & Development"],
    ["connect", "Integrations & Agents"],
    ["scale", "Scale & Branches"],
    ["activity", "Activity Log"],
    ["access", "Roles & Access"],
    ["settings", "Settings & Data"],
    ["verify", "Task Verification"],
  ]],
];
export const PAGE_KEYS = NAV.flatMap((g) => g[1].map((p) => p[0]));

// Default access matrix (spec §3). Columns: owner head perf seo social video editor writer partner analyst med
const M = (s) => {
  const cols = ["owner", "head", "perf", "seo", "social", "video", "editor", "writer", "partner", "analyst", "med"];
  return Object.fromEntries(s.split(" ").map((l, i) => [cols[i], l]));
};
const MATRIX = {
  owner:     M("e e n n n n n n n v n"),
  rdesk:     M("e e e e e e e e n n e"),
  home:      M("e n n n n n n n n n n"),
  myday:     M("e e e e e e e e e e e"),
  perfos:    M("e e e e e e e e e e e"),
  score:     M("e e e e e e e e e e e"),
  insights:  M("e e e n n n n n e e n"),
  reports:   M("e e v n n n n n n e n"),
  track:     M("e e e v v n n n n e n"),
  engine:    M("e e v n n n n n n v n"),
  ads:       M("e e e n n n n n n v n"),
  aplan:     M("e e e n n n n n n v n"),
  budget:    M("e e v n n n n n n v n"),
  bridge:    M("e e e n n n n n n e n"),
  smx:       M("e e v n n n n n n v n"),
  adeng:     M("e e e n n v v e n v v"),
  wdesk:     M("e e n v v v v e n v a"),
  content:   M("e e v v v v v e n v v"),
  cauto:     M("e e n v v v v e n v v"),
  cstrat:    M("e e n v v n n v n v n"),
  social:    M("e e v n e n n v n e n"),
  seoap:     M("e e v e v n n v n v n"),
  orm:       M("e e n n e n n n n v v"),
  pr:        M("e e n n v n n v e v v"),
  growth:    M("e e v v v n n v e v n"),
  cplan:     M("e e v v v v v e n v v"),
  cprod:     M("e e e e e e e e n v e"),
  pplay:     M("e a e e e v v e n v v"),
  platforms: M("e e v e e n n n n n n"),
  orgeng:    M("e e v v e v v e n v n"),
  seo:       M("e e v e v n n v n v n"),
  strategy:  M("e e n n n n n n v v n"),
  intel:     M("e e n v n n n e v v n"),
  lab:       M("e e e v e v v e n v v"),
  trust:     M("e e v v v n n v n v a"),
  partners:  M("e e n n n n n n e v n"),
  approve:   M("a a v n n n n n n v a"),
  team:      M("e e n n n n n n n v n"),
  training:  M("e e n n n n n n n n n"),
  sops:      M("e e v v v v v v v v v"),
  assets:    M("e e v v v v v v v v v"),
  connect:   M("e e v n n n n n n e n"),
  scale:     M("e e n n n n n n n v n"),
  verify:    M("a a n n n n n n n n n"),
  tech:      M("e e v n n n n n n e n"),
  activity:  M("e v n n n n n n n v n"),
  access:    M("e v n n n n n n n n n"),
  settings:  M("e v n n n n n n n n n"),
};

export const defaultAccess = () => {
  const out = {};
  for (const role of ROLE_KEYS) {
    out[role] = {};
    for (const page of PAGE_KEYS) out[role][page] = MATRIX[page]?.[role] || "n";
  }
  return out;
};

// Landing page per role (R.2): production roles land on their own desk.
export const LANDING = {
  owner: "owner",
  head: "owner",
  perf: "rdesk",
  seo: "rdesk",
  social: "rdesk",
  video: "rdesk",
  editor: "rdesk",
  writer: "wdesk",
  partner: "partners",
  analyst: "track",
  med: "rdesk",
};

export const DESK_NAME = {
  perf: "Ads Desk",
  seo: "SEO & Keywords Desk",
  social: "Posting & Community Desk",
  video: "Shoot, Edit & Design Desk",
  editor: "Edit Desk",
  writer: "Writer's Desk",
  med: "Doctor's Desk",
  head: "Marketing Head desk",
};
