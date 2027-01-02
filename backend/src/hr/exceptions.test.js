const test = require('node:test');
const assert = require('node:assert/strict');
const { stageChange } = require('./services/candidateStage');
const { didNotJoinProblem } = require('./controllers/lifecycleController');

test('a rejection needs its reason; "Other" needs a note', () => {
  assert.match(stageChange({ stage: 'Round 1 (HR)' }, 'Rejected', {}).error, /why/);
  assert.match(stageChange({ stage: 'Round 1 (HR)' }, 'Rejected', { reason: 'Other' }).error, /note/);
  const done = stageChange({ stage: 'Round 2 (Role)' }, 'Rejected', { reason: 'Did not clear the interview', round: 'Round 2 (Role)', note: '52%' });
  assert.equal(done.set.stage, 'Rejected');
  assert.equal(done.set.closedRound, 'Round 2 (Role)');
  assert.equal(done.set.nextFollowUp, '');
  assert.deepEqual([done.entry.from, done.entry.to], ['Round 2 (Role)', 'Rejected']);
});

test('hold remembers where it was; resume clears it', () => {
  const held = stageChange({ stage: 'Final round' }, 'Hold', { reason: 'Second opinion needed' });
  assert.equal(held.set.holdFrom, 'Final round');
  const back = stageChange({ stage: 'Hold', holdFrom: 'Final round' }, 'Final round', {});
  assert.equal(back.set.holdFrom, '');
  assert.equal(back.set.closedReason, '');
});

test('a joined candidate never changes stage; the same stage is refused', () => {
  assert.match(stageChange({ stage: 'Joined (TRP)' }, 'Rejected', { reason: 'x' }).error, /joined/);
  assert.match(stageChange({ stage: 'Offer' }, 'Offer', {}).error, /already/);
});

test('reconsidering a rejected candidate needs no reason', () => {
  const back = stageChange({ stage: 'Rejected', closedReason: 'Position filled' }, 'Round 1 (HR)', { note: 'New opening' });
  assert.equal(back.error, undefined);
  assert.equal(back.set.closedReason, '');
});

test('"did not join" only for a new joiner on probation, within 30 days', () => {
  assert.equal(didNotJoinProblem({ status: 'probation', joiningDate: '2026-12-01' }, '2026-12-11'), '');
  assert.match(didNotJoinProblem({ status: 'active', joiningDate: '2026-12-01' }, '2026-12-11'), /probation/);
  assert.match(didNotJoinProblem({ status: 'probation', joiningDate: '2026-10-01' }, '2026-12-11'), /30 days/);
  assert.equal(didNotJoinProblem({ status: 'probation', joiningDate: '2026-12-20' }, '2026-12-11'), '');
});
