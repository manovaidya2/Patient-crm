import { addDays, dow } from "../utils/dates.js";

const bound = n => Math.max(0, Math.min(100, n));
export const average = values => values.length ? values.reduce((sum, n) => sum + n, 0) / values.length : 0;
export const quarterOf = date => date.slice(0, 4) + "-Q" + Math.ceil(Number(date.slice(5, 7)) / 3);
export const progress = entry => average(entry.results.map(r => bound(100 * (r.current - r.start) / (r.target - r.start))));
export const weights = { kpi: 50, tasks: 15, okr: 15, growth: 10, behaviour: 10 };
export function performanceIndex({ card, tasks, reports, entries, departmentGoals, today, settings, joined }) {
  const start = addDays(today, -29);
  const recent = tasks.filter(t => t.dueDate >= start && (t.done || t.dueDate < today));
  const late = t => !t.done || !t.doneAt || new Date(t.doneAt).getTime() >= Date.parse(addDays(t.dueDate, 1) + "T00:00:00+05:30");
  const flags = recent.filter(late).length;
  const timeliness = recent.length ? 100 * (1 - flags / recent.length) : 100;
  const expected = [];
  for (let day = start; day < today; day = addDays(day, 1)) {
    if (day >= joined && dow(day) !== 0) expected.push(day);
  }
  const rate = expected.length ? 100 * expected.filter(day => reports.some(r => r.date === day && !r.late)).length / expected.length : 100;
  const goals = entries.filter(e => e.kind === "okr" && e.quarter === quarterOf(today) && e.scope === "individual");
  const points = entries.filter(e => e.kind === "growth" && e.status === "approved" && e.createdAt >= new Date(addDays(today, -89) + "T00:00:00+05:30"))
    .reduce((sum, e) => sum + e.points, 0);
  const parts = {
    kpi: card.score,
    tasks: Math.round(card.user.role === "med" ? timeliness : .7 * timeliness + .3 * rate),
    okr: Math.round(average((goals.length ? goals : departmentGoals).map(progress))),
    growth: Math.round(bound(100 * points / (settings.growthCap || 25))),
    behaviour: entries.find(e => e.kind === "review")?.behaviour ?? 70,
  };
  const w = settings.performanceWeights || weights;
  const index = Math.round(Object.keys(weights).reduce((sum, key) => sum + (parts[key] ?? 0) * w[key], 0) / 100);
  return { ...parts, index, points, flags, reported: reports.some(r => r.date === today) };
}
