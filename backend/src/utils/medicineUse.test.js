const { test } = require('node:test');
const assert = require('node:assert/strict');
const { dayOf, addDays, validDay, rangeFor, useRows, checkState, buildSheet, historyRows } = require('./medicineUse');

const at = (day, time) => new Date(`${day}T${time}:00.000+05:30`);
const items = [
  { _id: 'm1', code: 'WEDS', name: 'weds', kind: 'medicine', unit: 'g', currentStock: 177 },
  { _id: 'c1', code: 'RA-SW-PD-28', name: 'RA-SW-PD-28', kind: 'component', unit: 'tablet', currentStock: 444.5 },
  { _id: 'p1', code: 'BT-100', name: 'Bottle', kind: 'packing', unit: 'piece', currentStock: 40 },
];
const tx = (item, type, quantity, when, extra = {}) => ({ _id: `${item}-${type}-${when.getTime()}`, item, code: items.find((i) => i._id === item)?.code, type, quantity, createdAt: when, ...extra });
const DAY = '2026-12-07';
const VIA = 'weds (formula of WEDS)';
const txs = [
  tx('m1', 'consume', 500, at(DAY, '10:00'), { job: 'j1' }),
  tx('c1', 'consume', 60, at(DAY, '10:00'), { job: 'j1', via: VIA }),
  tx('m1', 'consume', 100, at(DAY, '12:30'), { job: 'j2' }),
  tx('c1', 'consume', 12, at(DAY, '12:30'), { job: 'j2', via: VIA }),
  tx('p1', 'consume', 3, at(DAY, '12:30'), { job: 'j2' }),
  tx('m1', 'return', 100, at(DAY, '15:00'), { job: 'j2' }),
  tx('c1', 'return', 12, at(DAY, '15:00'), { job: 'j2', via: VIA }),
  tx('c1', 'consume', 5, at(DAY, '16:00'), { note: 'Spilled' }),
  // Stock received and count corrections are not use.
  tx('c1', 'add', 300, at(DAY, '17:00')),
  tx('c1', 'adjust', 440, at(DAY, '17:30')),
];

test('India days, weeks from Monday and calendar months', () => {
  assert.equal(dayOf(new Date('2026-12-06T18:30:00.000Z')), '2026-12-07');
  assert.equal(dayOf(new Date('2026-12-07T18:29:59.000Z')), '2026-12-07');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(validDay('2026-02-30'), false);
  assert.equal(validDay('2026-02-28'), true);
  const day = rangeFor('day', DAY);
  assert.deepEqual([day.from, day.to, day.previous, day.next], [DAY, DAY, '2026-12-06', '2026-12-08']);
  assert.equal(day.start.toISOString(), '2026-12-06T18:30:00.000Z');
  assert.equal(day.end.toISOString(), '2026-12-07T18:30:00.000Z');
  // Thursday 10 Dec 2026 is in the week of Monday 7 to Sunday 13.
  const week = rangeFor('week', '2026-12-10');
  assert.deepEqual([week.from, week.to, week.days.length, week.previous, week.next], ['2026-12-07', '2026-12-13', 7, '2026-12-03', '2026-12-17']);
  assert.deepEqual([rangeFor('week', '2026-12-13').from, rangeFor('week', '2026-12-14').from], ['2026-12-07', '2026-12-14']);
  const month = rangeFor('month', '2026-02-14');
  assert.deepEqual([month.from, month.to, month.days.length, month.previous, month.next], ['2026-02-01', '2026-02-28', 28, '2026-01-31', '2026-03-01']);
  assert.throws(() => rangeFor('year', DAY), /day, week or month/);
  assert.throws(() => rangeFor('day', '7 Dec'), /valid date/);
});

test('one row per item: used, returned, net and the patients it went to; medicines first', () => {
  const rows = useRows(txs, items);
  assert.deepEqual(rows.map((r) => r.code), ['WEDS', 'RA-SW-PD-28', 'BT-100']);
  const weds = rows[0];
  assert.deepEqual([weds.used, weds.returned, weds.net, weds.entries, weds.patients, weds.otherEntries, weds.inStock], [600, 100, 500, 3, 2, 0, 177]);
  const tablet = rows[1];
  // 60 + 12 + 5 used, 12 returned; two jobs and one entry made on the Stocks page; drawn with WEDS by its formula.
  assert.deepEqual([tablet.used, tablet.returned, tablet.net, tablet.entries, tablet.patients, tablet.otherEntries], [77, 12, 65, 4, 2, 1]);
  assert.deepEqual(tablet.withMedicines, ['WEDS']);
  assert.equal(rows[2].net, 3);
  // An item deleted from Stocks still shows by its ledger code.
  assert.equal(useRows([tx('gone', 'consume', 4, at(DAY, '09:00'), { code: 'OLD' })], items)[0].code, 'OLD');
});

test('the day is verified by the Medicine Department, then re-verified by the doctor; a later stock entry reopens it', () => {
  const day = txs.filter((t) => t.createdAt < at(DAY, '15:30'));
  const opts = { day: DAY, today: DAY };
  assert.equal(checkState(null, day, opts).status, 'pending');
  assert.deepEqual([checkState(null, day, opts).entries, checkState(null, day, opts).items, checkState(null, day, opts).jobs], [7, 3, 2]);
  assert.equal(checkState(null, [], opts).status, 'empty');
  const verified = { verified: { at: at(DAY, '15:10'), byName: 'Meena', byRole: 'medicine_department', entries: 7, items: 3 } };
  assert.equal(checkState(verified, day, opts).status, 'verified');
  assert.equal(checkState(verified, day, opts).verified.byName, 'Meena');
  const both = { ...verified, reverified: { at: at(DAY, '15:20'), byName: 'Dr Garg', byRole: 'doctor' } };
  assert.equal(checkState(both, day, opts).status, 'reverified');
  // The spill at 16:00 came after both checks.
  const later = checkState(both, txs, opts);
  assert.deepEqual([later.status, later.changedAfterVerify, later.changedAfterReverify], ['pending', 1, 1]);
  // Verified again at 16:30: the doctor's earlier re-verification no longer covers it.
  const again = checkState({ ...both, verified: { ...verified.verified, at: at(DAY, '16:30') } }, txs, opts);
  assert.deepEqual([again.status, again.changedAfterVerify, again.changedAfterReverify > 0], ['verified', 0, true]);
  // Stock received after the check is not use and does not reopen it.
  assert.equal(checkState({ verified: { at: at(DAY, '16:30') }, reverified: { at: at(DAY, '16:40') } }, txs, opts).status, 'reverified');
  assert.equal(checkState(null, [], { day: '2026-12-09', today: DAY }).future, true);
});

test('the sheet of a week: rows for the whole week, a check for every day, totals on top', () => {
  const range = rangeFor('week', DAY);
  const next = tx('m1', 'consume', 50, at('2026-12-08', '11:00'), { job: 'j3' });
  const sheet = buildSheet({ range, txs: [...txs, next], items, checks: [{ day: DAY, verified: { at: at(DAY, '18:00'), byName: 'Meena' } }], today: '2026-12-08' });
  assert.equal(sheet.days.length, 7);
  assert.deepEqual(sheet.days.slice(0, 3).map((d) => [d.day, d.status, d.entries]), [[DAY, 'verified', 8], ['2026-12-08', 'pending', 1], ['2026-12-09', 'empty', 0]]);
  assert.equal(sheet.days[2].future, true);
  assert.equal(sheet.rows.find((r) => r.code === 'WEDS').net, 550);
  assert.deepEqual(sheet.totals, { items: 3, entries: 9, patients: 3, medicines: 1, components: 1 });
  assert.deepEqual([sheet.from, sheet.to, sheet.previous, sheet.next], ['2026-12-07', '2026-12-13', '2026-11-30', '2026-12-14']);
});

test('history of an item: newest first, each entry with its patient; an entry from the Stocks page with its reason', () => {
  const jobs = [{ _id: 'j1', patientName: 'Aarav', patientCode: 'A-1', poNumber: 'PO-1', phase: 1 }, { _id: 'j2', patientName: 'Diya', patientCode: 'D-2', poNumber: 'PO-2', phase: 2 }];
  const rows = historyRows(txs.filter((t) => t.item === 'c1'), jobs);
  assert.deepEqual(rows.map((r) => [r.type, r.quantity, r.patientName || r.note]), [['consume', 5, 'Spilled'], ['return', 12, 'Diya'], ['consume', 12, 'Diya'], ['consume', 60, 'Aarav']]);
  assert.deepEqual([rows[3].patientCode, rows[3].poNumber, rows[3].phase, rows[3].via, rows[3].day], ['A-1', 'PO-1', 1, VIA, DAY]);
  assert.equal(rows[0].jobId, '');
});
