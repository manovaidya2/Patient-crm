// The live "this record changed" signal for the open pages: which kind of record and its id, never the record itself.
// It comes from the database's own report of a change (utils/recordCache watchChanges), so it also covers a change
// made by another person, by a background job or by hand. An open page that shows that record then asks for it again,
// instead of asking every few seconds whether anything changed.
// Changes are gathered for a moment and sent together: one save often writes a record more than once.
const KINDS = {
  Patient: 'patient',
  PurchaseOrder: 'purchase-order',
  MedicineJob: 'medicine-job',
  StockItem: 'stock-item',
  CareSession: 'care-session',
  AppointmentManagementEntry: 'appointment',
};
// Staff of the Operation system (joined in realtime/salesSheetSocket).
const RECORDS_ROOM = 'records';
const EVENT = 'records:changed';
// More than this in one go (a migration, a bulk change): the pages are simply told "anything may have changed".
const MAX_ITEMS = 200;

// Returns onChange(modelName, id) for watchChanges. modelName null: changes may have been missed (the listening
// stopped for a while), so every page looks again. id null: any record of that kind.
const recordSignal = (getIo, { waitMs = 400, setTimer = setTimeout } = {}) => {
  let items = new Map();
  let all = false;
  let timer = null;
  const send = () => {
    timer = null;
    const payload = all || items.size > MAX_ITEMS ? { all: true } : { items: [...items.values()] };
    items = new Map();
    all = false;
    try { getIo()?.to(RECORDS_ROOM).emit(EVENT, payload); } catch { /* a signal that cannot be sent is only a later refresh */ }
  };
  return (modelName, id) => {
    if (modelName == null) all = true;
    else {
      const kind = KINDS[modelName];
      if (!kind) return;
      const key = id == null ? kind : `${kind}:${id}`;
      items.set(key, id == null ? [kind] : [kind, String(id)]);
    }
    if (timer) return;
    timer = setTimer(send, waitMs);
    timer?.unref?.();
  };
};

module.exports = { recordSignal, RECORDS_ROOM, KINDS, EVENT };
