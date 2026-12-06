// §8.1 Ad verdict rules, evaluated in order for every ad in Testing or Scaling.
// Verdicts only recommend; they never change a live ad on their own.

const sumBy = (rows, k) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);

export const adTotals = (metrics = []) => {
  const rows = [...metrics].sort((a, b) => (a.date < b.date ? -1 : 1));
  const t = {
    days: rows.length,
    spend: sumBy(rows, "spend"),
    impressions: sumBy(rows, "impressions"),
    views3s: sumBy(rows, "views3s"),
    clicks: sumBy(rows, "clicks"),
    leads: sumBy(rows, "leads"),
    qualified: sumBy(rows, "qualified"),
    frequency: rows.length ? Number(rows[rows.length - 1].frequency) || 0 : 0,
  };
  const ctrOf = (r) => {
    const imp = sumBy(r, "impressions");
    return imp ? (sumBy(r, "clicks") / imp) * 100 : 0;
  };
  t.hookRate = t.impressions ? (t.views3s / t.impressions) * 100 : 0;
  t.ctr = t.impressions ? (t.clicks / t.impressions) * 100 : 0;
  t.cpl = t.leads ? t.spend / t.leads : null;
  t.cpql = t.qualified ? t.spend / t.qualified : null;
  t.qualRate = t.leads ? (t.qualified / t.leads) * 100 : 0;
  t.ctrFirst3 = ctrOf(rows.slice(0, 3));
  t.ctrLast3 = ctrOf(rows.slice(-3));
  return t;
};

export const adVerdict = (ad, settings) => {
  const targetCpql = Number(ad.targetCpql) || settings.targetCpql;
  const targetCpl = settings.targetCpl;
  const targetQualRate = settings.targetQualRate;
  const t = adTotals(ad.metrics);
  const V = (code, reason, action) => ({ code, reason, action, totals: t });

  if (!t.qualified && t.spend >= 1.5 * targetCpql)
    return V("Stop", `No qualified lead after spending ₹${Math.round(t.spend)} (≥ 1.5 × target CPQL).`, "Pause today; log learning; do not edit and relaunch the same ad.");
  if (t.days < 3 && t.spend < 1.5 * targetCpql)
    return V("Learning", "Fewer than 3 days of data.", "Do not touch; check after day 3.");
  if (t.days >= 6 && t.frequency >= 3 && t.ctrFirst3 > 0 && t.ctrLast3 < 0.7 * t.ctrFirst3)
    return V("Refresh", `Frequency ${t.frequency.toFixed(1)} and CTR fell from ${t.ctrFirst3.toFixed(2)}% to ${t.ctrLast3.toFixed(2)}%.`, "New version with same angle, new hook and first 3 seconds; keep old running until the new one is live.");
  if (t.cpql !== null && t.cpql <= targetCpql && t.qualified >= 5)
    return V("Scale", `CPQL ₹${Math.round(t.cpql)} at or below target with ${t.qualified} qualified leads.`, "Raise budget 20% every 3 days while CPQL holds; make two new hooks.");
  if (t.cpql !== null && t.cpql <= 1.3 * targetCpql)
    return V("Keep", `CPQL ₹${Math.round(t.cpql)} within 1.3 × target.`, "Let it run; review Monday.");
  if (t.cpql !== null && t.cpql > 2 * targetCpql)
    return V("Stop", `CPQL ₹${Math.round(t.cpql)} above 2 × target.`, "Pause and log the learning.");
  if (t.impressions && t.hookRate < 25)
    return V("Fix", `Hook rate ${t.hookRate.toFixed(1)}% under 25%.`, "New first 3 seconds; keep the rest.");
  if (t.impressions && t.ctr < 0.8)
    return V("Fix", `CTR ${t.ctr.toFixed(2)}% under 0.8%.`, "Sharpen belief shift and call to action; make the next step feel safe.");
  if (t.cpl !== null && t.cpl > targetCpl)
    return V("Fix", `CPL ₹${Math.round(t.cpl)} above target ₹${targetCpl}.`, "Shorten form, match page headline, add trust line.");
  if (t.leads && t.qualRate < targetQualRate)
    return V("Fix", `Qualified rate ${t.qualRate.toFixed(0)}% below target ${targetQualRate}%.`, "Speak to one segment; add qualifying question; avoid \"free\".");
  return V("Keep", "No rule triggered.", "Let it run; review Monday.");
};

// Weekly plan check (§8.1): 3 to 5 tests, hypothesis, one variable, one S4 test, ~70% budget on proven winners.
export const weeklyPlanCheck = (testsNextWeek, liveAds) => {
  const checks = [];
  const n = testsNextWeek.length;
  checks.push({ ok: n >= 3 && n <= 5, text: `3 to 5 tests planned (now ${n})` });
  checks.push({ ok: n > 0 && testsNextWeek.every((a) => (a.hypothesis || "").length >= 15), text: "Every test has a hypothesis (at least 15 characters)" });
  checks.push({ ok: n > 0 && testsNextWeek.every((a) => a.variable && !String(a.variable).includes(",")), text: "Every test changes one variable" });
  checks.push({ ok: testsNextWeek.some((a) => a.segment === "S4"), text: "At least one test targets segment S4 (Tried everything)" });
  const winners = liveAds.filter((a) => a.provenWinner).reduce((s, a) => s + (a.budget || 0), 0);
  const total = liveAds.reduce((s, a) => s + (a.budget || 0), 0) + testsNextWeek.reduce((s, a) => s + (a.budget || 0), 0);
  const pct = total ? Math.round((winners / total) * 100) : 0;
  checks.push({ ok: pct >= 60 && pct <= 80, text: `About 70% of budget on proven winners (now ${pct}%)` });
  return { ok: checks.every((c) => c.ok), checks };
};
