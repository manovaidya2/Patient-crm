// A chit is written by itself from the formulation sheet. At "Primary packing & chits" the Medicine Department can
// correct what came wrong on it (when it is taken, the dose text, the small note) for this patient. The sheet stays as
// the doctor sent it; the chit keeps what it said before (`edited.was`) and who changed it.
const CHIT_FIELDS = ['when', 'dose', 'note'];
const CHIT_FIELD_NAMES = { when: 'timing', dose: 'dose', note: 'note' };
const text = (v) => String(v ?? '');
const sameText = (a, b) => CHIT_FIELDS.every((f) => text(a?.[f]) === text(b?.[f]));

// Puts the corrected text on one chit (a plain object). Returns the names of what changed ([] = nothing).
// A corrected chit is ticked again on its pack. Text put back to what the sheet says is no correction any more.
const correctChit = (chit, next, { byName, at = new Date() }) => {
  const changed = CHIT_FIELDS.filter((f) => text(chit[f]) !== text(next[f]));
  if (!changed.length) return [];
  const was = chit.edited?.was || { when: text(chit.when), dose: text(chit.dose), note: text(chit.note) };
  CHIT_FIELDS.forEach((f) => { chit[f] = text(next[f]); });
  if (sameText(chit, was)) delete chit.edited; else chit.edited = { byName, at, was };
  Object.assign(chit, { confirmed: false, confirmedByName: undefined, confirmedAt: undefined });
  return changed.map((f) => CHIT_FIELD_NAMES[f]);
};

// The chits of a changed sheet (`fresh`, just made from it) take over the work done on the old ones:
// - a correction of the Medicine Department stays while the sheet still says what it said when the chit was corrected
//   (a sheet text changed since then is newer, so it wins);
// - a chit whose medicine, timing, dose and days did not change keeps its tick.
const keepChitWork = (fresh, old = []) => fresh.map((c) => {
  const o = old.find((x) => x.key === c.key);
  if (!o) return c;
  const kept = o.edited?.was && sameText(c, o.edited.was) ? { ...c, when: o.when, dose: o.dose, note: o.note, edited: o.edited } : c;
  const same = o.name === kept.name && o.when === kept.when && o.dose === kept.dose && Number(o.days) === Number(kept.days);
  return same && o.confirmed ? { ...kept, confirmed: true, confirmedByName: o.confirmedByName, confirmedAt: o.confirmedAt } : kept;
});

module.exports = { CHIT_FIELDS, correctChit, keepChitWork };
