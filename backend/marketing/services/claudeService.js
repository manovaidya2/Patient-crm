import { CLAIM_RULES, CLINIC_CONTEXT } from "../config/seedData.js";
import AiCall from "../models/AiCall.js";
import { todayIST } from "../utils/dates.js";
import { httpError } from "../utils/validators.js";
import { raiseAlert } from "./alertService.js";
import { audit } from "./auditService.js";
import { scanClaims } from "./claimScanner.js";
import { getSettings } from "./settingsService.js";

// Server-side Claude calls only (spec §7.4). Key lives in ANTHROPIC_API_KEY, never in the database or the browser.
const API_URL = "https://api.anthropic.com/v1/messages";
const MODEL = () => process.env.AI_MODEL || "claude-sonnet-5-5";
const PRICE_IN = () => Number(process.env.AI_PRICE_IN_PER_MTOK || 3);
const PRICE_OUT = () => Number(process.env.AI_PRICE_OUT_PER_MTOK || 15);

// Never send patient names, phone numbers or emails to the model.
export const scrubPII = (text) =>
  String(text || "")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email removed]")
    .replace(/(\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/g, "[phone removed]");

const NEVER_SAY = CLAIM_RULES.filter((r) => r.severity === "block").map((r) => r.label).join("; ");
const SYSTEM = `${CLINIC_CONTEXT}
Never say: ${NEVER_SAY}.
Do not invent facts, numbers, studies or links. Use only facts given in the brief or research; if a fact is missing, leave a [fact needed] marker.
Never include patient names, phone numbers or medical records.`;

export const monthSpend = async () => {
  const start = new Date(`${todayIST().slice(0, 7)}-01T00:00:00Z`);
  const rows = await AiCall.aggregate([{ $match: { at: { $gte: start } } }, { $group: { _id: null, cost: { $sum: "$costUsd" }, calls: { $sum: 1 } } }]);
  return rows[0] || { cost: 0, calls: 0 };
};

export const askClaude = async (req, { purpose, prompt, json = false, maxTokens = 2000, context = "all" }) => {
  if (!process.env.ANTHROPIC_API_KEY) throw httpError(503, "Claude is not connected. Set ANTHROPIC_API_KEY in the server environment.");
  const settings = await getSettings();
  const cap = Number(settings.aiMonthlyCapUsd) || 0;
  const spent = await monthSpend();
  if (cap && spent.cost >= cap) throw httpError(429, "The monthly AI cost cap is reached. The Owner can raise it in Settings.");
  const content = scrubPII(prompt) + (json ? "\n\nReply with valid JSON only, no prose and no code fences." : "");
  const call = { purpose, model: MODEL(), user: req.user?._id };
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: MODEL(), max_tokens: maxTokens, system: SYSTEM, messages: [{ role: "user", content }] }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body?.error?.message || `Claude API error ${res.status}`);
    const text = (body.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
    call.tokensIn = body.usage?.input_tokens || 0;
    call.tokensOut = body.usage?.output_tokens || 0;
    call.costUsd = (call.tokensIn * PRICE_IN() + call.tokensOut * PRICE_OUT()) / 1e6;
    const claims = await scanClaims(text, { context });
    call.ok = true;
    call.claimBlocked = !claims.ok;
    await AiCall.create(call);
    await audit(req, "ai_call", "ai", { label: purpose, after: { tokensIn: call.tokensIn, tokensOut: call.tokensOut, costUsd: call.costUsd, claimBlocked: call.claimBlocked } });
    if (cap && spent.cost + call.costUsd >= 0.8 * cap)
      for (const r of ["head", "owner"]) await raiseAlert({ key: `aicap:${todayIST().slice(0, 7)}:${r}`, type: "ai_cap", targetRole: r, text: "AI monthly cost is at 80% of the cap.", link: "/settings" });
    let data = text;
    if (json) {
      const m = text.match(/[[{][\s\S]*[\]}]/);
      try {
        data = JSON.parse(m ? m[0] : text);
      } catch {
        throw httpError(502, "Claude did not return valid JSON. Try again.");
      }
    }
    return { data, claims, aiWritten: true };
  } catch (err) {
    if (!call.ok) await AiCall.create({ ...call, ok: false, error: err.message });
    throw err.statusCode ? err : httpError(502, err.message);
  }
};
