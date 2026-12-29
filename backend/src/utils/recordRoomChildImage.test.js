const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pickChildImage, childImagesFor, childImageFor } = require('./recordRoomChildImage');
const { RECEPTION_IDS, CHILD_IMAGE_ID } = require('./receptionFlow');

const entry = (id, { code = '', date = '2026-12-01', patientId = '', image = '' } = {}) => ({
  _id: id, appointmentCode: code, appointmentDate: date,
  values: { [RECEPTION_IDS.patientId]: patientId, [CHILD_IMAGE_ID]: image },
});
const pick = (record, entries, patientCode) => pickChildImage(record, entries, CHILD_IMAGE_ID, patientCode);

test('child image is found by the Patient ID, however it was typed in the Records Room', () => {
  const entries = [entry('a1', { code: 'APT-1001', patientId: 'A-041226-11', image: '/uploads/sales-sheet/child-1.jpg' })];
  const image = pick({ patientId: ' a- 041226 -11 ', appointmentId: '' }, entries);
  assert.deepEqual(image, { url: '/uploads/sales-sheet/child-1.jpg', appointmentCode: 'APT-1001', appointmentDate: '2026-12-01', patientId: 'A-041226-11' });
});

test('child image is found by the Appointment ID, and by a Patient ID typed into the Appointment ID box', () => {
  const entries = [entry('a1', { code: 'APT-1001', patientId: 'A-041226-11', image: '/uploads/sales-sheet/child-1.jpg' })];
  assert.equal(pick({ patientId: '', appointmentId: 'apt 1001' }, entries).url, '/uploads/sales-sheet/child-1.jpg');
  assert.equal(pick({ patientId: '', appointmentId: 'A-041226-11' }, entries).url, '/uploads/sales-sheet/child-1.jpg');
});

test('a linked patient is found by their present Patient ID too', () => {
  const entries = [entry('a1', { code: 'APT-1001', patientId: 'B-051226-12', image: '/uploads/sales-sheet/child-2.jpg' })];
  assert.equal(pick({ patientId: 'old id', appointmentId: '' }, entries), null);
  assert.equal(pick({ patientId: 'old id', appointmentId: '' }, entries, 'B-051226-12').url, '/uploads/sales-sheet/child-2.jpg');
});

test('the appointment of the entry comes first, else the newest appointment that has an image', () => {
  const entries = [
    entry('a1', { code: 'APT-1001', date: '2026-10-01', patientId: 'A-011026-11', image: '/uploads/sales-sheet/old.jpg' }),
    entry('a2', { code: 'APT-2002', date: '2026-12-10', patientId: 'A-011026-11', image: '/uploads/sales-sheet/new.jpg' }),
    entry('a3', { code: 'APT-3003', date: '2026-12-20', patientId: 'A-011026-11', image: '' }),
  ];
  assert.equal(pick({ patientId: 'A-011026-11', appointmentId: 'APT-1001' }, entries).url, '/uploads/sales-sheet/old.jpg');
  assert.equal(pick({ patientId: 'A-011026-11', appointmentId: '' }, entries).url, '/uploads/sales-sheet/new.jpg');
  // The entry's own appointment has no image: the patient's newest one is used.
  assert.equal(pick({ patientId: 'A-011026-11', appointmentId: 'APT-3003' }, entries).url, '/uploads/sales-sheet/new.jpg');
});

test('another patient, a short ID or a value that is not an upload gives no image', () => {
  const entries = [
    entry('a1', { code: 'APT-1001', patientId: 'A-041226-11', image: '/uploads/sales-sheet/child-1.jpg' }),
    entry('a2', { code: 'APT-2002', patientId: 'C-061226-13', image: 'javascript:alert(1)' }),
    entry('a3', { code: 'A1', patientId: 'A1', image: '/uploads/sales-sheet/short.jpg' }),
  ];
  assert.equal(pick({ patientId: 'A-041226-12', appointmentId: '' }, entries), null);
  assert.equal(pick({ patientId: 'C-061226-13', appointmentId: 'APT-2002' }, entries), null);
  assert.equal(pick({ patientId: 'A1', appointmentId: 'A1' }, entries), null);
  assert.equal(pick({ patientId: '', appointmentId: '' }, entries), null);
});

test('values kept as a Map (a loaded document) are read the same way', () => {
  const values = new Map([[RECEPTION_IDS.patientId, 'A-041226-11'], [CHILD_IMAGE_ID, '/uploads/sales-sheet/child-1.jpg']]);
  const image = pick({ patientId: 'A-041226-11' }, [{ _id: 'a1', appointmentCode: 'APT-1001', appointmentDate: '2026-12-01', values }]);
  assert.equal(image.url, '/uploads/sales-sheet/child-1.jpg');
});

test('without a database nothing is looked up and nothing fails', async () => {
  assert.equal((await childImagesFor([{ _id: 'r1', patientId: 'A-041226-11' }])).size, 0);
  assert.equal(await childImageFor({ _id: 'r1', patientId: 'A-041226-11' }), null);
  assert.equal(await childImageFor(null), null);
});
