const { test } = require('node:test');
const assert = require('node:assert/strict');
const { componentDetailsOf } = require('./careContext');

test('care context includes only the patient phase components ticked on the Treatment & PO paper', () => {
  const details = componentDetailsOf({ delivery: { components: ['dosDontsDiet', 'sensoryGuidance', 'querySupport', 'unknown'] } });
  assert.match(details.details, /Do's & Don'ts \+ Diet Plan Guidance — 2 dedicated guidance\/review sessions/);
  assert.match(details.details, /Sensory \/ Neurotouch Therapy Guidance/);
  assert.match(details.details, /Multiple Query Support & Resolution/);
  assert.doesNotMatch(details.details, /Functional Skills \/ Independence Plan|unknown/);
  assert.equal(componentDetailsOf({ delivery: { components: [] } }).details, '');
});
