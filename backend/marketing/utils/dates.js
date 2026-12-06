// Dates are stored as YYYY-MM-DD in India time (Asia/Kolkata). Timestamps stay UTC.
const IST_OFFSET_MIN = 330;

export const todayIST = (now = new Date()) => new Date(now.getTime() + IST_OFFSET_MIN * 60000).toISOString().slice(0, 10);
export const nowISTMinutes = (now = new Date()) => {
  const d = new Date(now.getTime() + IST_OFFSET_MIN * 60000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
export const parseD = (s) => new Date(`${s}T00:00:00Z`);
export const fmt = (d) => d.toISOString().slice(0, 10);
export const addDays = (s, n) => {
  const d = parseD(s);
  d.setUTCDate(d.getUTCDate() + n);
  return fmt(d);
};
export const dow = (s) => parseD(s).getUTCDay();
export const mondayOf = (s) => addDays(s, -((dow(s) + 6) % 7));
export const monthOf = (s) => s.slice(0, 7);
export const nextMonth = (s) => {
  const [y, m] = s.slice(0, 7).split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};
export const daysInMonth = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};
export const daysBetween = (a, b) => Math.round((parseD(b) - parseD(a)) / 86400000);

// Period key (R.1): daily resets every day, weekly every Monday, monthly on the 1st.
export const periodKey = (frequency, date = todayIST()) => {
  if (frequency === "w") return `W${mondayOf(date)}`;
  if (frequency === "m") return `M${monthOf(date)}`;
  return `D${date}`;
};
export const periodRange = (period, date = todayIST()) => {
  if (period === "w") return [mondayOf(date), addDays(mondayOf(date), 6)];
  if (period === "m") return [`${monthOf(date)}-01`, `${monthOf(date)}-${String(daysInMonth(monthOf(date))).padStart(2, "0")}`];
  return [date, date];
};
