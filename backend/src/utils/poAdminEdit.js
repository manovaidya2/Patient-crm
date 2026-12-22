// The Admin changes a purchase order at any step (asked 2026-12-22: "admin po ki amount ya kuch v kavi v edit kar
// sakta hain ... jo save ho gai hain ya pichhe ki steps hain wo v"). The Super Admin works as the Admin.
//   - What can be changed here: the PO value, the treatment / package name, the notes, and more PO paper images.
//   - Nothing that was done is undone: the verified steps, the payments, the medicine request and the medicine stay
//     as they are. Every change is kept on the PO with who, when and why (`adminEdits`), and shown on its page.
//   - The PO value is used by the balance of the PO at once. The phase fields the older screens read (the phase total
//     and its PO paper) follow, when they were taken from this PO.
// Free of the database, so it can be tested alone: the controller loads and saves.
const { totals } = require('./purchaseOrderRecord');

const fail = (message, statusCode = 400) => { throw Object.assign(new Error(message), { statusCode }); };
const line = (value, max) => String(value ?? '').trim().replace(/[\r\n\t]+/g, ' ').slice(0, max);
const text = (value, max) => String(value ?? '').trim().slice(0, max);
const rs = (n) => `Rs ${Number(n || 0).toLocaleString('en-IN')}`;
const images = (n) => `${n} image${n === 1 ? '' : 's'}`;
const valueIn = (value) => {
  const raw = String(value ?? '').replace(/,/g, '').trim();
  const n = Number(raw);
  if (raw === '' || !Number.isFinite(n) || n <= 0 || n > 100000000) fail('Enter a valid PO value (above 0)');
  return Math.round(n * 100) / 100;
};

// Which statuses the Admin's change is for. A PO that In Transit sent back is corrected in its own box, because that
// sends it to In Transit again.
const assertEditable = (po) => {
  if (po.status === 'cancelled') fail('This purchase order is cancelled, so it cannot be changed', 409);
  if (po.status === 'rejected') fail('In Transit sent this purchase order back. Correct it in the "Sent back" box: it then goes to In Transit again', 409);
};

// What the Admin changed, from what was sent: [{ field, label, from, to, value }]. A field that was not sent, or
// was sent as it already is, is not a change.
const adminChanges = (po, body = {}, newImages = []) => {
  const changes = [];
  // An empty box, or the value as it is, leaves the PO value alone (an old PO may have none).
  const sent = String(body.amount ?? '').replace(/,/g, '').trim();
  if (sent !== '' && Number(sent) !== Number(po.amount || 0)) {
    const next = valueIn(sent);
    changes.push({ field: 'amount', label: 'PO value', from: rs(po.amount), to: rs(next), value: next });
  }
  if (body.packageName !== undefined) {
    const next = line(body.packageName, 200);
    if (next !== (po.packageName || '')) changes.push({ field: 'packageName', label: 'Treatment / package', from: po.packageName || 'not written', to: next || 'not written', value: next });
  }
  if (body.notes !== undefined) {
    const next = text(body.notes, 2000);
    if (next !== (po.notes || '')) changes.push({ field: 'notes', label: 'Notes', from: line(po.notes, 200) || 'none', to: line(next, 200) || 'none', value: next });
  }
  if (newImages.length) {
    const had = (po.paperImages || []).length;
    changes.push({ field: 'paperImages', label: 'PO paper', from: images(had), to: images(had + newImages.length), value: newImages });
  }
  return changes;
};

// Puts the changes on the PO, and on the phase (`stage`) where it follows this PO. Returns lines for the log that
// say what else moved, or did not.
const applyAdminChanges = (po, stage, changes) => {
  const also = [];
  for (const change of changes) {
    if (change.field === 'amount') {
      const before = Number(po.amount || 0);
      po.amount = change.value;
      if (po.paperValues && typeof po.paperValues === 'object') {
        po.paperValues = { ...po.paperValues, totals: { ...(po.paperValues.totals || {}), ...totals(po.paperValues, change.value) } };
        if (typeof po.markModified === 'function') po.markModified('paperValues');
      }
      if (stage && stage.purchaseOrder === po.poNumber) {
        if (Number(stage.totalAmount || 0) === before) { stage.totalAmount = change.value; also.push(`Phase ${po.phase} total ${rs(before)} -> ${rs(change.value)}`); }
        if (stage.poPaper?.totals) stage.poPaper = { ...stage.poPaper, totals: { ...stage.poPaper.totals, ...totals(stage.poPaper.values || {}, change.value) } };
      }
      if (Number(po.carriedForwardAmount || 0) > 0) also.push(`${rs(po.carriedForwardAmount)} of this PO is on ${po.carriedForwardToNumber || 'a newer PO'}; that PO was not changed`);
      if (po.previousPoNumber) also.push(`this PO was made for the balance of ${po.previousPoNumber}; that PO was not changed`);
    } else if (change.field === 'packageName') {
      const before = po.packageName || '';
      po.packageName = change.value;
      if (stage && stage.purchaseOrder === po.poNumber && (stage.packageName || '') === before) stage.packageName = change.value;
    } else if (change.field === 'notes') po.notes = change.value;
    else if (change.field === 'paperImages') po.paperImages.push(...change.value);
  }
  return also;
};

// The change as it is kept on the PO and written in its log.
const changeLines = (changes) => changes.map((c) => `${c.label}: ${c.from} -> ${c.to}`);
const editRecord = (changes, { byName, byRole, reason, at = new Date() }) => ({ at, byName, byRole, reason, changes: changes.map(({ field, label, from, to }) => ({ field, label, from, to })) });

module.exports = { assertEditable, adminChanges, applyAdminChanges, changeLines, editRecord };
