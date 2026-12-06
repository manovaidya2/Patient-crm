import { defaultAccess, levelRank, LEVELS, PAGE_KEYS } from "../config/roles.js";
import RoleAccess from "../models/RoleAccess.js";

let cache = {};
let cacheAt = 0;

const resolveAccess = (role, overrides, defaults = defaultAccess()[role] || {}) => {
  const pages = Object.fromEntries(PAGE_KEYS.map((page) => {
    const value = overrides instanceof Map ? overrides.get(page) : overrides?.[page];
    return [page, LEVELS.includes(value) ? value : defaults[page] || "n"];
  }));
  if (role === "owner" && levelRank(pages.access) < levelRank("e")) pages.access = "e";
  return pages;
};

export const getAccessFor = async (role, { fresh = false } = {}) => {
  if (Date.now() - cacheAt > 30000) {
    cache = {};
    cacheAt = Date.now();
  }
  if (!fresh && cache[role]) return cache[role];
  const generation = cache;
  const row = await RoleAccess.findOne({ role }).lean();
  if (generation !== cache) return getAccessFor(role, { fresh });
  const pages = resolveAccess(role, row?.pages);
  cache[role] = pages;
  return pages;
};

export const getAccessMatrix = async () => {
  const defaults = defaultAccess();
  const rows = await RoleAccess.find().lean();
  const byRole = new Map(rows.map((row) => [row.role, row.pages]));
  return Object.fromEntries(Object.entries(defaults).map(([role, pages]) => [role, resolveAccess(role, byRole.get(role), pages)]));
};

export const clearAccessCache = () => {
  cache = {};
};

export const can = (pages, page, level = "v") => levelRank(pages?.[page]) >= levelRank(level);
export const canAny = (pages, list, level = "v") => list.some((p) => can(pages, p, level));
