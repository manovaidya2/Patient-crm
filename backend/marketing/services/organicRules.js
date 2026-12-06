// §8.5 organic post verdicts (7 days after posting, vs that platform's median reach).
export const postVerdict = (r, medianReach) => {
  const reach = Number(r.reach) || 0;
  if (!reach) return { code: "No data", action: "Add the 7-day results." };
  const shares = Number(r.shares) || 0;
  const saves = Number(r.saves) || 0;
  const follows = Number(r.follows) || 0;
  const dms = Number(r.dms) || 0;
  const eng = ((Number(r.likes) || 0) + (Number(r.comments) || 0) + saves + shares) / reach;
  const med = Number(medianReach) || reach;
  if (shares / reach >= 0.01 || reach >= 2.5 * med) return { code: "Double down", action: "Make part 2 this week; make it a series; test it as a small ad." };
  if (saves / reach >= 0.02 && reach < med) return { code: "Fix the hook", action: "Re-cut with a new first line and repost." };
  if (reach >= med && follows / reach < 0.003) return { code: "Fix follow reason", action: "Add series name and \"follow for one tip a day\"; check the bio." };
  if (reach >= med && dms === 0) return { code: "Add a lead path", action: "Comment keyword with automatic DM; pinned WhatsApp link." };
  if (eng < 0.02 && reach < med) return { code: "Retire or rework", action: "Do not repeat the angle; log why." };
  return { code: "Normal", action: "Keep the series going." };
};

export const median = (arr) => {
  const a = arr.filter((x) => Number.isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return 0;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

// §8.3 organic target calculator.
export const organicTargets = (goal, rates, shares) => {
  const enquiries = goal / ((rates.enquiryToQualified || 30) / 100);
  const visits = enquiries / ((rates.visitToEnquiry || 5) / 100);
  const reach = visits / ((rates.reachToVisit || 2.5) / 100);
  const posts = reach / (rates.avgReachPerPost || 3000);
  const perWeek = posts / 4.33;
  const split = Object.fromEntries(Object.entries(shares || {}).map(([k, v]) => [k, Math.round((perWeek * v) / 100 * 10) / 10]));
  return { enquiries: Math.round(enquiries), profileVisits: Math.round(visits), reachNeeded: Math.round(reach), postsPerMonth: Math.ceil(posts), postsPerWeek: Math.round(perWeek * 10) / 10, split };
};
