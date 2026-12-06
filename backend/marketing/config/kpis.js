// KRAs and KPIs per role (spec R.3 and §9). dir: "min" = at least, "max" = at most.
// period: d (per day), w (per week), m (per month). Source keys are defined in R.4.

const K = (kra, name, key, dir, target, period, w) => ({ kra, name, key, dir, target, period, w });

export const ROLE_KPIS = {
  head: {
    kras: { "Lead delivery": 40, Efficiency: 25, "Team discipline": 20, "Content and brand": 15 },
    kpis: [
      K("Lead delivery", "Qualified leads per day (average)", "qual_avg", "min", 60, "d", 2),
      K("Lead delivery", "Lead consistency", "consistency", "min", 75, "m", 1),
      K("Lead delivery", "Next month ready to post", "cp_ready", "min", 90, "m", 2),
      K("Efficiency", "Cost per qualified lead", "cpql", "max", 400, "m", 2),
      K("Efficiency", "Fake and wrong lead rate", "fake_rate", "max", 10, "m", 1),
      K("Team discipline", "Team checklist completion", "team_chk", "min", 85, "w", 2),
      K("Team discipline", "End-of-day reports submitted", "eod_rate", "min", 90, "w", 1),
      K("Content and brand", "Posts ready for the next 7 days", "content_ready", "min", 7, "w", 1),
      K("Content and brand", "Planned content posted on time", "content_otp", "min", 90, "m", 1),
    ],
  },
  perf: {
    kras: { "Paid lead performance": 50, "Testing and optimisation": 25, "Reporting hygiene": 25 },
    kpis: [
      K("Paid lead performance", "Paid qualified leads per day", "paid_qual_avg", "min", 40, "d", 2),
      K("Paid lead performance", "Cost per qualified lead", "cpql", "max", 400, "m", 2),
      K("Paid lead performance", "Fake and wrong lead rate", "fake_rate", "max", 10, "m", 1),
      K("Paid lead performance", "Production steps done on time", "cp_ontime", "min", 90, "m", 2),
      K("Testing and optimisation", "New creatives launched", "manual", "min", 6, "w", 2),
      K("Testing and optimisation", "Experiments concluded", "exps_done", "min", 2, "m", 1),
      K("Reporting hygiene", "Daily numbers entered", "data_entry", "min", 95, "m", 2),
      K("Reporting hygiene", "Checklist completion", "chk", "min", 90, "w", 1),
    ],
  },
  seo: {
    kras: { "Search visibility": 40, Publishing: 35, "Technical health": 25 },
    kpis: [
      K("Search visibility", "Pages indexed", "indexed_pct", "min", 90, "m", 2),
      K("Search visibility", "Keywords in top 10", "kw_top10", "min", 5, "m", 2),
      K("Search visibility", "Organic qualified leads", "chq:seo", "min", 60, "m", 1),
      K("Search visibility", "Production steps done on time", "cp_ontime", "min", 90, "m", 2),
      K("Search visibility", "New keywords added", "seo_kwnew", "min", 15, "w", 1),
      K("Search visibility", "Backlinks and citations live", "seo_links", "min", 8, "m", 1),
      K("Publishing", "Blog posts published", "blog", "min", 8, "m", 2),
      K("Publishing", "Google Business Profile posts", "manual", "min", 8, "m", 1),
      K("Technical health", "Technical audit items closed", "manual", "min", 4, "m", 1),
      K("Technical health", "Checklist completion", "chk", "min", 90, "w", 1),
      K("Technical health", "Pages reviewed", "seo_pagesrev", "min", 5, "w", 1),
    ],
  },
  social: {
    kras: { Consistency: 35, "Engagement and growth": 35, "Enquiries generated": 30 },
    kpis: [
      K("Consistency", "Planned posts published on time", "content_otp", "min", 90, "m", 2),
      K("Consistency", "Posts published", "posted", "min", 20, "m", 1),
      K("Consistency", "Checklist completion", "chk", "min", 90, "w", 2),
      K("Consistency", "Production steps done on time", "cp_ontime", "min", 90, "m", 2),
      K("Engagement and growth", "Reply time to comments and DMs (hours)", "manual", "max", 2, "w", 1),
      K("Engagement and growth", "New followers", "manual", "min", 250, "w", 1),
      K("Engagement and growth", "Average reach per reel", "manual", "min", 5000, "w", 1),
      K("Engagement and growth", "Saves per reel", "manual", "min", 60, "w", 1),
      K("Enquiries generated", "DM enquiries logged", "manual", "min", 30, "w", 2),
      K("Enquiries generated", "Qualified leads from social", "chq:social", "min", 60, "m", 2),
    ],
  },
  video: {
    kras: { Delivery: 50, Quality: 50 },
    kpis: [
      K("Delivery", "Videos delivered on schedule", "content_otp", "min", 90, "m", 2),
      K("Delivery", "Production backlog (Shoot + Edit)", "backlog", "max", 5, "w", 1),
      K("Delivery", "Checklist completion", "chk", "min", 90, "w", 1),
      K("Delivery", "Production steps done on time", "cp_ontime", "min", 90, "m", 2),
      K("Quality", "Average reel 3-second hold", "manual", "min", 50, "m", 1),
      K("Quality", "Saves per reel", "manual", "min", 60, "m", 1),
      K("Quality", "Reels needing re-edit", "manual", "max", 2, "m", 1),
    ],
  },
  editor: {
    kras: { "Edit delivery": 100 },
    kpis: [
      K("Edit delivery", "Production steps done on time", "cp_ontime", "min", 90, "m", 2),
      K("Edit delivery", "Overdue edits", "cp_over", "max", 0, "w", 2),
    ],
  },
  writer: {
    kras: { "Idea pipeline": 30, "Writing output": 40, Discipline: 30 },
    kpis: [
      K("Idea pipeline", "New ideas added to the bank", "ideas", "min", 10, "w", 2),
      K("Idea pipeline", "Ideas turned into scripts", "manual", "min", 8, "w", 2),
      K("Idea pipeline", "Production steps done on time", "cp_ontime", "min", 90, "m", 2),
      K("Writing output", "Scripts and posts delivered on time", "content_otp", "min", 90, "m", 2),
      K("Writing output", "Blog drafts delivered", "manual", "min", 8, "m", 1),
      K("Writing output", "Pieces delivered vs weekly target", "cw_out", "min", 100, "w", 2),
      K("Writing output", "Average quality score", "cw_qc", "min", 90, "m", 1),
      K("Writing output", "Approved first time", "cw_first", "min", 80, "m", 1),
      K("Discipline", "Checklist completion", "chk", "min", 90, "w", 2),
      K("Discipline", "End-of-day reports submitted", "eod_rate", "min", 90, "w", 1),
    ],
  },
  partner: {
    kras: { Pipeline: 40, Results: 40, Discipline: 20 },
    kpis: [
      K("Pipeline", "New partners contacted", "manual", "min", 5, "w", 2),
      K("Pipeline", "Active partners", "partners_active", "min", 10, "m", 2),
      K("Results", "Referrals received", "referrals", "min", 20, "m", 2),
      K("Results", "Events completed", "events_done", "min", 1, "m", 1),
      K("Results", "Cost per patient from events", "event_cpp", "max", 4000, "m", 1),
      K("Discipline", "Checklist completion", "chk", "min", 90, "w", 1),
    ],
  },
  analyst: {
    kras: { "Data accuracy": 50, Reporting: 50 },
    kpis: [
      K("Data accuracy", "Daily numbers entered", "data_entry", "min", 95, "m", 2),
      K("Data accuracy", "Leads missing a quality tag", "manual", "max", 5, "m", 1),
      K("Data accuracy", "Tracking setup complete", "track_pct", "min", 100, "m", 1),
      K("Reporting", "End-of-day reports submitted", "eod_rate", "min", 90, "w", 1),
      K("Reporting", "Weekly report sent on time", "manual", "min", 4, "m", 2),
      K("Reporting", "Checklist completion", "chk", "min", 90, "w", 1),
    ],
  },
  med: {
    kras: { "Review speed and quality": 70, "Consent and proof": 30 },
    kpis: [
      K("Review speed and quality", "Review turnaround (hours)", "manual", "max", 24, "w", 2),
      K("Review speed and quality", "Items waiting for approval", "approval_queue", "max", 3, "d", 1),
      K("Review speed and quality", "Compliance misses found after posting", "manual", "max", 0, "m", 2),
      K("Consent and proof", "Testimonials waiting for consent", "consent_pending", "max", 0, "d", 1),
      K("Consent and proof", "Checklist completion", "chk", "min", 90, "w", 1),
    ],
  },
  owner: { kras: {}, kpis: [] },
};
