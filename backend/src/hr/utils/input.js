// Reading what a form sent: each helper gives the clean value, or `undefined` when the value cannot be accepted.
const text = (value, max = 200) => String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const longText = (value, max = 1000) => String(value ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);

// A calendar day 'YYYY-MM-DD' ('' = cleared).
const day = (value) => {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return undefined;
  const [year, month, date] = match.slice(1).map(Number);
  const made = new Date(Date.UTC(year, month - 1, date));
  const real = made.getUTCFullYear() === year && made.getUTCMonth() === month - 1 && made.getUTCDate() === date;
  return real && year >= 1930 && year <= 2100 ? raw : undefined;
};

// A time of day 'HH:MM', 24 hour ('' = cleared).
const time = (value) => {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const match = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return undefined;
  const [hours, minutes] = match.slice(1).map(Number);
  return hours <= 23 && minutes <= 59 ? `${String(hours).padStart(2, '0')}:${match[2]}` : undefined;
};
const minutesOf = (clock) => { const [h, m] = String(clock || '').split(':').map(Number); return h * 60 + m; };

// A whole number between two limits ('' / null = nothing chosen).
const wholeNumber = (value, min, max) => {
  if (value === '' || value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : undefined;
};
const oneOf = (list, value) => (value === '' || value === null || value === undefined ? '' : list.includes(value) ? value : undefined);

// Phone as typed, kept to digits, spaces and + - ( ). At least 7 digits when filled.
const phone = (value) => {
  const raw = String(value ?? '').trim().replace(/[^\d+\-() ]/g, '').replace(/\s+/g, ' ').slice(0, 20);
  if (!raw) return '';
  return raw.replace(/\D/g, '').length >= 7 ? raw : undefined;
};
const email = (value) => {
  const raw = String(value ?? '').trim().toLowerCase().slice(0, 120);
  if (!raw) return '';
  return /^\S+@\S+\.\S+$/.test(raw) ? raw : undefined;
};

module.exports = { text, longText, day, time, minutesOf, wholeNumber, oneOf, phone, email };
