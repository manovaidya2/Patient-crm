const test = require('node:test');
const assert = require('node:assert/strict');
const { correctChit, keepChitWork } = require('./chitEdit');

const chit = (extra = {}) => ({ key: 'ghrit-1', itemKey: 'ghrit', n: 1, of: 2, name: 'Medhya Ghrit', when: 'सुबह', dose: '1 चम्मच', days: 30, note: '', ...extra });
const by = { byName: 'Meena', at: new Date('2026-12-18T10:00:00Z') };

test('a corrected chit keeps what it said before and who changed it, and is ticked again', () => {
  const c = chit({ confirmed: true, confirmedByName: 'Prachi', confirmedAt: new Date() });
  assert.deepEqual(correctChit(c, { when: 'रात', dose: '1 चम्मच', note: '' }, by), ['timing']);
  assert.deepEqual([c.when, c.confirmed, c.edited.byName, c.edited.was.when], ['रात', false, 'Meena', 'सुबह']);
  // A second correction still remembers the text of the sheet, not the first correction.
  assert.deepEqual(correctChit(c, { when: 'रात', dose: '2 चम्मच', note: 'दूध के साथ' }, { byName: 'Prachi' }), ['dose', 'note']);
  assert.deepEqual([c.edited.byName, c.edited.was.when, c.edited.was.dose, c.edited.was.note], ['Prachi', 'सुबह', '1 चम्मच', '']);
  assert.deepEqual(correctChit(c, { when: 'रात', dose: '2 चम्मच', note: 'दूध के साथ' }, by), [], 'the same text again is no change');
  // Put back to what the sheet says: no correction any more.
  assert.deepEqual(correctChit(c, { when: 'सुबह', dose: '1 चम्मच', note: '' }, by), ['timing', 'dose', 'note']);
  assert.equal(c.edited, undefined);
});

test('a changed sheet: the correction stays while the sheet says the same, a newer sheet text wins; ticks follow the text', () => {
  const corrected = chit(); correctChit(corrected, { when: 'रात', dose: '1 चम्मच', note: '' }, by);
  corrected.confirmed = true; corrected.confirmedByName = 'Meena';
  const other = chit({ key: 'ark-1', itemKey: 'ark', name: 'Ark', confirmed: true, confirmedByName: 'Meena' });
  // The sheet changed elsewhere (another medicine): both chits are made again with the same text.
  let next = keepChitWork([chit(), chit({ key: 'ark-1', itemKey: 'ark', name: 'Ark' }), chit({ key: 'new-1', itemKey: 'new', name: 'New' })], [corrected, other]);
  assert.deepEqual([next[0].when, next[0].edited.was.when, next[0].confirmed], ['रात', 'सुबह', true], 'the correction and its tick stay');
  assert.deepEqual([next[1].confirmed, next[2].confirmed, next[2].edited], [true, undefined, undefined]);
  // The Admin changed this medicine's dose on the sheet: the sheet is newer than the correction.
  next = keepChitWork([chit({ dose: '2 चम्मच' })], [corrected]);
  assert.deepEqual([next[0].when, next[0].dose, next[0].edited, next[0].confirmed], ['सुबह', '2 चम्मच', undefined, undefined]);
});
