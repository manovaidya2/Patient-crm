const net = require('net');

// Office WiFi for Start day / End day (asked 2026-12-17: "start day ... office k wifi se hi mark ho ... office ki do wifi
// hain"). A web page cannot read the WiFi name, so the office is known by the internet address (public IP) its WiFi
// goes out with. Every phone and computer on one office WiFi shows the same public IPv4 address. With IPv6 every
// device has its own address, but all of them share the first four blocks (the /64 network), so IPv6 is matched by those.

// The address the request came from. Behind a proxy (nginx, a host's load balancer) the connection comes from the
// proxy (a private address) and the real one is in a header: HR_CLIENT_IP_HEADER (e.g. x-real-ip) when set, else the
// LAST entry of x-forwarded-for (the one our own proxy added; earlier entries can be typed by anyone). A connection
// straight from the internet is believed as it is, so nobody can pretend to be in the office by sending a header.
const clientIp = (req) => {
  const direct = clean(req.socket?.remoteAddress || req.connection?.remoteAddress || '');
  if (direct && !isPrivate(direct)) return direct;
  const named = String(process.env.HR_CLIENT_IP_HEADER || '').trim().toLowerCase();
  const last = (value) => String(value || '').split(',').map((s) => s.trim()).filter(Boolean).pop() || '';
  return clean(last(named ? req.headers?.[named] : '') || last(req.headers?.['x-forwarded-for'])) || direct;
};

// "::ffff:1.2.3.4" (IPv4 written as IPv6) -> "1.2.3.4"; ports and brackets dropped.
const clean = (raw) => {
  let ip = String(raw || '').trim().replace(/^\[|\]$/g, '');
  if (/^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(ip)) ip = ip.slice(7);
  if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(ip)) ip = ip.split(':')[0];
  return net.isIP(ip) ? ip.toLowerCase() : '';
};

// The four blocks of an IPv6 address that name its network, written out in full.
const v6Network = (ip) => {
  const [head, tail = ''] = ip.split('::');
  const a = head ? head.split(':') : [];
  const b = tail ? tail.split(':') : [];
  const full = ip.includes('::') ? [...a, ...Array(8 - a.length - b.length).fill('0'), ...b] : a;
  return full.slice(0, 4).map((part) => part.padStart(4, '0')).join(':');
};

// What is stored and compared: the IPv4 address itself, or "v6:" + the IPv6 network.
const networkKey = (ip) => {
  const value = clean(ip);
  if (!value) return '';
  return net.isIP(value) === 6 ? `v6:${v6Network(value)}` : value;
};
const describeKey = (key) => (key.startsWith('v6:') ? `${key.slice(3)}::/64 (IPv6)` : key);

// The office network this address belongs to, or null.
const matchNetwork = (ip, networks = []) => {
  const key = networkKey(ip);
  return key ? networks.find((n) => n.key === key) || null : null;
};

// Addresses that are never the office's public internet address (this computer, the local network). Seen when the
// server runs on the same machine or in the same building, not through the internet.
const isPrivate = (ip) => /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(ip) || ip === '::1' || /^f[cd]/i.test(ip) || /^fe80/i.test(ip);

module.exports = { clientIp, clean, networkKey, describeKey, matchNetwork, isPrivate };
