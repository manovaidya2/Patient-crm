const mongoose = require('mongoose');
const { asyncHandler } = require('../../../../middleware/errorHandler');
const HrSettings = require('../../../models/HrSettings');
const HrWfh = require('../models/HrWfh');
const { loadSettings, loadPeople, ensureProfile } = require('../../../services/people');
const { logActivity } = require('../../../services/activity');
const { today: todayOf, addDays } = require('../../../utils/dates');
const input = require('../../../utils/input');
const R = require('../rules');
const S = require('../service');
const N = require('../network');

// Office networks (Start day / End day only from the office WiFi) and work-from-home days (any network that day).
// Asked 2026-12-17. The networks: the Super Admin only (Super Admin settings). WFH days: HR.
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const MAX_NETWORKS = 10;
const MAX_WFH_DAYS = 62;

// What the HR page needs: the networks, whether the rule is on, and the network of the person looking at it now.
// How an address is shown: a local one as it is ("::1 (this computer)"), else the network it stands for.
const shownOf = (ip, key) => (N.isPrivate(ip) ? `${ip}${['::1', '127.0.0.1'].includes(ip) ? ' (this computer)' : ' (local network)'}` : N.describeKey(key));
const networksView = (settings, req) => {
  const ip = N.clientIp(req);
  const match = N.matchNetwork(ip, settings.officeNetworks);
  return {
    on: Boolean(settings.officeNetworkOnly),
    networks: settings.officeNetworks.map((n) => ({ ...n, shown: shownOf(n.ip || '', n.key), local: N.isPrivate(n.ip || '') })),
    here: { ip, key: N.networkKey(ip), shown: ip ? shownOf(ip, N.networkKey(ip)) : '', match: match?.name || '', private: ip ? N.isPrivate(ip) : false },
  };
};

// @route GET /api/hr/attendance/networks
const getNetworks = asyncHandler(async (req, res) => {
  res.json({ success: true, ...networksView(await loadSettings(), req) });
});

const saveNetworks = async (req, patch) => {
  const { viewSettings } = require('../../../utils/settings');
  const doc = await HrSettings.findOneAndUpdate({ key: 'main' }, { $set: { ...patch, updatedByName: req.user.name || '' } }, { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }).lean();
  return viewSettings(doc);
};

// @route POST /api/hr/attendance/networks   { name, ip? }   No ip = the network this request comes from.
const addNetwork = asyncHandler(async (req, res) => {
  const settings = await loadSettings();
  const name = input.text(req.body?.name, 60);
  const typed = String(req.body?.ip || '').trim();
  const ip = typed ? N.clean(typed) : N.clientIp(req);
  if (!name) return fail(res, 400, 'Give the network a name, e.g. Office WiFi 1');
  if (!ip) return fail(res, 400, typed ? 'This is not an internet address. It looks like 49.36.112.20' : 'The address of your network could not be read');
  // A local address (this computer, a building network) is never the office's internet address. It can be typed by
  // hand only to test on one computer (the CRM running on localhost).
  if (N.isPrivate(ip) && !typed) return fail(res, 400, `${ip} is an address inside a building network, not the office's internet address. Open the CRM through its internet link and add the network from there. To test on this computer only, type ${ip} in Address.`);
  const key = N.networkKey(ip);
  const same = settings.officeNetworks.find((n) => n.key === key);
  if (same) return fail(res, 409, `This network is already saved as "${same.name}"`);
  if (settings.officeNetworks.some((n) => n.name.toLowerCase() === name.toLowerCase())) return fail(res, 409, `A network named "${name}" is already saved`);
  if (settings.officeNetworks.length >= MAX_NETWORKS) return fail(res, 400, `Up to ${MAX_NETWORKS} networks can be saved`);
  const next = await saveNetworks(req, { officeNetworks: [...settings.officeNetworks, { key, ip, name, addedByName: req.user.name || '', addedAt: new Date() }] });
  logActivity(req, { area: 'settings', action: 'Office network added', text: `Office network "${name}" added (${N.describeKey(key)})`, refType: 'settings' });
  res.status(201).json({ success: true, ...networksView(next, req) });
});

// @route DELETE /api/hr/attendance/networks/:key
const removeNetwork = asyncHandler(async (req, res) => {
  const settings = await loadSettings();
  const key = String(req.params.key || '');
  const found = settings.officeNetworks.find((n) => n.key === key);
  if (!found) return fail(res, 404, 'This network was not found');
  const rest = settings.officeNetworks.filter((n) => n.key !== key);
  // The last network cannot go while the rule is on: nobody could start their day.
  if (!rest.length && settings.officeNetworkOnly) return fail(res, 409, 'Switch off "Office network only" first: without a network nobody could start the day');
  const next = await saveNetworks(req, { officeNetworks: rest });
  logActivity(req, { area: 'settings', action: 'Office network removed', text: `Office network "${found.name}" removed`, refType: 'settings' });
  res.json({ success: true, ...networksView(next, req) });
});

// @route POST /api/hr/attendance/networks/switch   { on }
const switchNetworks = asyncHandler(async (req, res) => {
  const on = req.body?.on === true || req.body?.on === 'true';
  const settings = await loadSettings();
  if (on && !settings.officeNetworks.length) return fail(res, 409, 'Add the office network first');
  const next = await saveNetworks(req, { officeNetworkOnly: on });
  logActivity(req, { area: 'settings', action: on ? 'Office network only: on' : 'Office network only: off', text: on ? 'Start day and End day now work only from the office networks (and anywhere on a work-from-home day)' : 'Start day and End day work from any network', refType: 'settings' });
  res.json({ success: true, ...networksView(next, req) });
});

// ---------- Work from home ----------
const formatWfh = (w) => ({ id: String(w._id), profileId: String(w.employee), employeeName: w.employeeName, date: w.date, note: w.note, byName: w.byName, createdAt: w.createdAt });

// @route GET /api/hr/attendance/wfh?from=&to=   (default: 30 days back to 60 days ahead)
const listWfh = asyncHandler(async (req, res) => {
  const today = todayOf();
  const from = input.day(req.query.from) || addDays(today, -30);
  const to = input.day(req.query.to) || addDays(today, 60);
  const rows = await HrWfh.find({ date: { $gte: from, $lte: to } }).sort({ date: 1, employeeName: 1 }).limit(1000).lean();
  res.json({ success: true, today, from, to, days: rows.map(formatWfh) });
});

// @route POST /api/hr/attendance/wfh   { person, from, to, note }   One work-from-home day for every working day in the span.
const addWfh = asyncHandler(async (req, res) => {
  const from = input.day(req.body?.from);
  const to = input.day(req.body?.to || req.body?.from);
  if (!req.body?.person) return fail(res, 400, 'Choose the person');
  if (!from || !to) return fail(res, 400, 'Choose the dates');
  if (to < from) return fail(res, 400, 'The last day cannot be before the first');
  const span = R.daysFromTo(from, to);
  if (span.length > MAX_WFH_DAYS) return fail(res, 400, `Mark up to ${MAX_WFH_DAYS} days at a time`);
  const settings = await loadSettings();
  const people = await loadPeople(settings);
  const person = people.find((p) => p.id === req.body.person || p.profileId === req.body.person);
  if (!person || person.excluded) return fail(res, 404, 'This person was not found');
  const holidays = S.holidaySet(settings);
  const weeklyOff = S.weeklyOffOf(person, settings);
  const days = span.filter((day) => !R.autoCode(day, { holidays, weeklyOff }));
  if (!days.length) return fail(res, 400, 'These days are all weekly offs or holidays');
  const profile = await ensureProfile(person.id, req);
  const note = input.text(req.body?.note, 300);
  const existing = new Set((await HrWfh.find({ employee: profile._id, date: { $in: days } }).select('date').lean()).map((w) => w.date));
  const fresh = days.filter((day) => !existing.has(day));
  if (fresh.length) await HrWfh.insertMany(fresh.map((date) => ({ employee: profile._id, employeeName: person.name, date, note, byName: req.user.name || '' })), { ordered: false }).catch((error) => { if (error.code !== 11000) throw error; });
  logActivity(req, { area: 'attendance', action: 'Work from home marked', text: `${person.name}: work from home on ${fresh.length} day${fresh.length === 1 ? '' : 's'} (${from}${to !== from ? ` to ${to}` : ''})`, refType: 'employee', refId: profile._id });
  res.status(201).json({ success: true, added: fresh.length, already: existing.size, skipped: span.length - days.length });
});

// @route DELETE /api/hr/attendance/wfh/:id
const removeWfh = asyncHandler(async (req, res) => {
  const row = mongoose.isValidObjectId(req.params.id) ? await HrWfh.findById(req.params.id) : null;
  if (!row) return fail(res, 404, 'This work-from-home day was not found');
  await row.deleteOne();
  logActivity(req, { area: 'attendance', action: 'Work from home removed', text: `${row.employeeName}: work from home on ${row.date} removed`, refType: 'employee', refId: row.employee });
  res.json({ success: true });
});

module.exports = { getNetworks, addNetwork, removeNetwork, switchNetworks, listWfh, addWfh, removeWfh, networksView };
