import { CLAIM_RULES } from "../config/seedData.js";
import ClaimRule from "../models/ClaimRule.js";

let rules = null;
let rulesAt = 0;

const loadRules = async () => {
  if (rules && Date.now() - rulesAt < 60000) return rules;
  const rows = await ClaimRule.find({ active: true }).lean();
  rules = (rows.length ? rows : CLAIM_RULES).map((r) => ({ ...r, re: new RegExp(r.pattern, "gi") }));
  rulesAt = Date.now();
  return rules;
};
export const resetClaimCache = () => {
  rules = null;
};

// §8.7: must run on every script, caption, ad, article and AI output.
// context "ad" also applies rules that block in ads only.
export const scanClaims = async (input, { context = "all" } = {}) => {
  const text = (Array.isArray(input) ? input : [input]).filter(Boolean).join("\n");
  const list = await loadRules();
  const issues = [];
  for (const r of list) {
    if (r.context === "ad" && context !== "ad") continue;
    r.re.lastIndex = 0;
    const found = text.match(r.re);
    if (found) issues.push({ label: r.label, severity: r.severity, reason: r.reason, matches: [...new Set(found.map((m) => m.toLowerCase()))] });
  }
  const blocks = issues.filter((i) => i.severity === "block");
  return { ok: blocks.length === 0, blocks, warns: issues.filter((i) => i.severity === "warn"), issues };
};

export const assertNoClaims = async (input, opts) => {
  const res = await scanClaims(input, opts);
  if (!res.ok) {
    const err = new Error(`Risky claim words: ${res.blocks.map((b) => `${b.matches.join(", ")} (${b.reason})`).join("; ")}`);
    err.statusCode = 422;
    err.claims = res;
    throw err;
  }
  return res;
};
