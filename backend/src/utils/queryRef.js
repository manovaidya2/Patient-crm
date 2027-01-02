// The Query ID of a patient query (user, 2026-12-18): Q-000123, a running number (Counter "patient-query").
// Every new query gets the next one when it is saved (AdviceRequest pre-save). The queries made before IDs existed get
// theirs once, in the order they were made, before the first new number is given out (ensureQueryRefs), so the oldest
// query is Q-000001.
const KEY = 'patient-query';
const formatRef = (n) => `Q-${String(n).padStart(6, '0')}`;
// "q123", "Q-123", "000123", "Q-000123" -> "Q-000123"; '' when it is not a Query ID.
const parseRef = (text) => {
  const m = String(text || '').trim().match(/^q?-?\s*0*(\d{1,7})$/i);
  return m && Number(m[1]) > 0 ? formatRef(Number(m[1])) : '';
};

const dbUp = () => require('mongoose').connection.readyState === 1;
let done = false;
let running = null;
const ensureQueryRefs = async () => {
  if (done || !dbUp()) return;
  if (!running) {
    running = (async () => {
      const AdviceRequest = require('../models/AdviceRequest');
      const Counter = require('../models/Counter');
      const missing = await AdviceRequest.find({ $or: [{ ref: null }, { ref: '' }] }).select('_id').sort({ createdAt: 1, _id: 1 }).lean();
      for (const row of missing) {
        // eslint-disable-next-line no-await-in-loop
        const ref = formatRef(await Counter.next(KEY));
        // eslint-disable-next-line no-await-in-loop
        await AdviceRequest.updateOne({ _id: row._id, $or: [{ ref: null }, { ref: '' }] }, { $set: { ref } });
      }
      done = true;
    })().finally(() => { running = null; });
  }
  await running;
};

// The next Query ID ('' without a database).
const newQueryRef = async () => {
  if (!dbUp()) return '';
  await ensureQueryRefs();
  return formatRef(await require('../models/Counter').next(KEY));
};

module.exports = { formatRef, parseRef, ensureQueryRefs, newQueryRef };
