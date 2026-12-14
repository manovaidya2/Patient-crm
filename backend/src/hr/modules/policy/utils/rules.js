// The policy module's rules, kept pure (no database) so they can be tested: letter merge fields, notice and last
// working day, full and final, grievance deadlines, celebrations, pulse scores.
const { addDays, daysBetween } = require('../../../utils/dates');

// '2026-12-09' -> '09 Dec 2026' (letters are read by people, not by the system).
const letterDate = (day) => {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return '';
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
};
const rupees = (amount) => `Rs ${Math.round(Number(amount) || 0).toLocaleString('en-IN')}`;

// The {{fields}} a template uses, each once, in the order they first appear (subject first).
const mergeFields = (...texts) => {
  const seen = [];
  texts.join('\n').replace(/\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g, (match, field) => { if (!seen.includes(field)) seen.push(field); return match; });
  return seen;
};

// Fills a template. `values`: field -> text. A field without a value stays visible as [field].
const fillTemplate = ({ subject = '', body = '' }, values = {}) => {
  const missing = [];
  const put = (text) => String(text).replace(/\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g, (match, field) => {
    const value = values[field];
    if (value === undefined || value === null || String(value).trim() === '') { if (!missing.includes(field)) missing.push(field); return `[${field}]`; }
    return String(value);
  });
  return { subject: put(subject), body: put(body), missing };
};

// Notice days for a person: shorter on probation (settings noticeProbationDays / noticeConfirmedDays).
const noticeDaysFor = (status, settings) => (status === 'probation' ? settings.noticeProbationDays : settings.noticeConfirmedDays);
const lastWorkingDayFrom = (resignationDate, noticeDays) => (resignationDate ? addDays(resignationDate, Number(noticeDays) || 0) : '');

// The fields a letter fills by itself, from what HR keeps. Anything else is typed on the generator.
// person: the joined person (utils/person buildPerson) or null; candidate / offer: records or null; exitCase or null.
const autoValues = ({ person = null, candidate = null, offer = null, exitCase = null, managerName = '', settings, today }) => {
  const v = { date: letterDate(today), probationDays: settings.probationDays, noticeProbation: settings.noticeProbationDays, noticeConfirmed: settings.noticeConfirmedDays };
  if (person) {
    Object.assign(v, { name: person.name, designation: person.designation, department: person.department, code: person.code, joining: letterDate(person.joiningDate), manager: managerName });
    if (person.pay?.ctc) v.ctc = `${rupees(person.pay.ctc)} per month`;
    if (person.exitDate) v.lwd = letterDate(person.exitDate);
  }
  if (candidate) Object.assign(v, { name: v.name || candidate.name, designation: v.designation || candidate.role });
  if (offer) {
    if (offer.role) v.designation = v.designation || offer.role;
    if (offer.ctc) v.ctc = `${rupees(offer.ctc)} per month`;
    if (offer.joiningDate) v.joining = letterDate(offer.joiningDate);
  }
  if (exitCase) {
    Object.assign(v, { resDate: letterDate(exitCase.resignationDate), notice: exitCase.noticeDays, lwd: letterDate(exitCase.lastWorkingDay) || v.lwd });
    if (exitCase.daysServed !== null && exitCase.daysServed !== undefined) {
      v.served = exitCase.daysServed;
      v.shortfall = Math.max(0, (Number(exitCase.noticeDays) || 0) - (Number(exitCase.daysServed) || 0));
    }
    const f = exitCase.fnf?.result;
    if (f) Object.assign(v, { pay: rupees(f.pending), incentive: rupees(f.incentive), deductions: rupees(f.recovery + f.advance + f.other), net: f.net < 0 ? `minus ${rupees(-f.net)}` : rupees(f.net) });
  }
  Object.keys(v).forEach((key) => { if (v[key] === '' || v[key] === undefined || v[key] === null) delete v[key]; else v[key] = String(v[key]); });
  return v;
};

const daysInMonth = (day) => { const [y, m] = day.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };

// Full and final (sample exitFnf): daily rate = monthly gross / days in the month of the last working day.
// pending = daily x paid days; minus notice shortfall x daily, advance balance and other deductions; plus incentive.
const fullAndFinal = ({ pay = {}, lastWorkingDay, payDays, incentive = 0, advance = 0, other = 0, noticeDays = 0, daysServed = null }) => {
  const gross = (Number(pay.basic) || 0) + (Number(pay.hra) || 0) + (Number(pay.allowance) || 0) || Number(pay.ctc) || 0;
  // The days the salary is counted on: as set on the salary (30, 31 ...), else the days of that month.
  const dim = Number(pay.monthDays) || (lastWorkingDay ? daysInMonth(lastWorkingDay) : 30);
  const daily = gross / dim;
  // Paid days default: the days of that month up to the last working day.
  const days = payDays !== null && payDays !== undefined && payDays !== '' ? Number(payDays) : lastWorkingDay ? Number(lastWorkingDay.slice(8)) : 0;
  const shortfall = daysServed === null || daysServed === undefined || daysServed === '' ? 0 : Math.max(0, (Number(noticeDays) || 0) - Number(daysServed));
  const round = (n) => Math.round(n);
  const result = {
    gross: round(gross), daysInMonth: dim, daily: Math.round(daily * 100) / 100, payDays: days,
    pending: round(daily * days), incentive: round(Number(incentive) || 0), shortfallDays: shortfall, recovery: round(shortfall * daily),
    advance: round(Number(advance) || 0), other: round(Number(other) || 0),
  };
  result.net = result.pending + result.incentive - result.recovery - result.advance - result.other;
  return result;
};

// Days served so far (resignation day to the last working day, or to today while still serving).
const daysServedBy = (resignationDate, lastWorkingDay, today) => {
  if (!resignationDate) return 0;
  const end = lastWorkingDay && lastWorkingDay < today ? lastWorkingDay : today;
  return Math.max(0, daysBetween(resignationDate, end));
};

// Grievance deadline from its severity (sample: Low 7, Medium 3, High 1, Critical same day).
const resolveByFor = (date, severity, slaDays) => addDays(date, slaDays[severity] ?? 3);

// Birthdays and work anniversaries in the next `days` days (anniversaries only from the first full year).
const celebrations = (people, today, days = 30) => {
  const out = [];
  people.forEach((person) => {
    [['Birthday', person.dob], ['Work anniversary', person.joiningDate]].forEach(([kind, from]) => {
      if (!from) return;
      for (let i = 0; i <= days; i += 1) {
        const day = addDays(today, i);
        if (day.slice(5) === from.slice(5) && (kind === 'Birthday' || from < day)) {
          const years = Number(day.slice(0, 4)) - Number(from.slice(0, 4));
          out.push({ date: day, kind, id: person.id, name: person.name, years: kind === 'Work anniversary' ? years : null, today: i === 0 });
          break;
        }
      }
    });
  });
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
};

// Pulse: averages out of 5 and eNPS = % promoters (9-10) - % detractors (0-6).
const pulseScores = (responses) => {
  const avg = (key) => { const list = responses.map((r) => Number(r[key])).filter((n) => n > 0); return list.length ? Math.round((list.reduce((a, b) => a + b, 0) / list.length) * 10) / 10 : null; };
  const nps = responses.map((r) => r.recommend).filter((n) => n !== null && n !== undefined && n !== '').map(Number);
  const enps = nps.length ? Math.round(((nps.filter((n) => n >= 9).length - nps.filter((n) => n <= 6).length) / nps.length) * 100) : null;
  return { week: avg('week'), clarity: avg('clarity'), support: avg('support'), enps, responses: nps.length, band: enps === null ? '' : enps >= 30 ? 'Strong' : enps >= 0 ? 'Okay' : 'Concern' };
};

module.exports = { letterDate, rupees, mergeFields, fillTemplate, noticeDaysFor, lastWorkingDayFrom, autoValues, fullAndFinal, daysServedBy, resolveByFor, celebrations, pulseScores, daysInMonth };
