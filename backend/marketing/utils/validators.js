export const isFullUrl = (v) => /^https?:\/\/[^\s/$.?#].[^\s]*\.[^\s]+/i.test(String(v || "").trim());
export const listOf = (v) =>
  (Array.isArray(v) ? v : String(v || "").split(","))
    .map((s) => String(s).trim())
    .filter(Boolean);
export const httpError = (statusCode, message, extra = {}) => Object.assign(new Error(message), { statusCode, ...extra });
export const wordCount = (t) => String(t || "").trim().split(/\s+/).filter(Boolean).length;
