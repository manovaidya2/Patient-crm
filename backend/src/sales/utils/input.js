// Reading what a form sent: each helper gives the clean value, or `undefined` when the value cannot be accepted.
const text = (value, max = 200) => String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, max);

// Phone as typed, kept to digits, spaces and + - ( ). At least 7 digits when filled ('' = not given).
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

module.exports = { text, phone, email };
