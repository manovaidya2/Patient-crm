import test from 'node:test';
import assert from 'node:assert/strict';
import { touches, joiner } from './recordsChanged.js';

test('a page is told only about the records it shows', () => {
  const message = { items: [['patient', 'p1'], ['care-session', 's1'], ['medicine-job']] };
  assert.equal(touches(message, [['patient', 'p1']]), true);
  assert.equal(touches(message, [['patient', 'p2']]), false);
  assert.equal(touches(message, [['purchase-order', 'p1']]), false, 'the same id of another kind is another record');
  assert.equal(touches(message, [['care-session']]), true, 'a list listens for any record of its kind');
  assert.equal(touches(message, [['purchase-order']]), false);
  assert.equal(touches(message, [['medicine-job', 'j9']]), true, 'a change that could not be tied to one record counts for every record of the kind');
  assert.equal(touches(message, [['purchase-order', 'x'], ['patient', 'p1']]), true);
});

test('an id that is not known yet matches nothing; "all" and a new connection match everything', () => {
  const message = { items: [['patient', 'p1']] };
  assert.equal(touches(message, [['patient', undefined]]), false);
  assert.equal(touches(message, [['patient', null]]), false);
  assert.equal(touches(message, [['patient', '']]), false);
  assert.equal(touches(message, []), false);
  assert.equal(touches({ all: true }, [['patient', 'p2']]), true);
  assert.equal(touches(null, [['patient', 'p2']]), true);
  assert.equal(touches({}, [['patient', 'p1']]), false);
});

const clock = () => {
  let t = 0;
  const timers = [];
  const setTimer = (fn, ms) => { const timer = { fn, at: t + ms }; timers.push(timer); return timer; };
  const clearTimer = (timer) => { const i = timers.indexOf(timer); if (i >= 0) timers.splice(i, 1); };
  const advance = (ms) => { t += ms; timers.filter((x) => x.at <= t).sort((a, b) => a.at - b.at).forEach((x) => { clearTimer(x); x.fn(); }); };
  return { now: () => t, setTimer, clearTimer, advance, waiting: () => timers.length };
};

test('a run of changes is one refresh, and refreshes keep their distance', () => {
  const c = clock();
  let runs = 0;
  const refresh = joiner(() => { runs += 1; }, { waitMs: 500, everyMs: 2500, now: c.now, setTimer: c.setTimer, clearTimer: c.clearTimer });
  refresh(); refresh(); refresh();
  c.advance(499);
  assert.equal(runs, 0);
  c.advance(1);
  assert.equal(runs, 1, 'three calls, one run');
  // A change right after the run is not lost: it runs when the distance is over.
  c.advance(100);
  refresh();
  c.advance(2300);
  assert.equal(runs, 1);
  c.advance(100);
  assert.equal(runs, 2);
  // Long after the last run, a change waits only the short time again.
  c.advance(10000);
  refresh();
  c.advance(500);
  assert.equal(runs, 3);
});

test('a waiting refresh can be dropped (the page was left)', () => {
  const c = clock();
  let runs = 0;
  const refresh = joiner(() => { runs += 1; }, { waitMs: 400, now: c.now, setTimer: c.setTimer, clearTimer: c.clearTimer });
  refresh();
  refresh.cancel();
  assert.equal(c.waiting(), 0);
  c.advance(1000);
  assert.equal(runs, 0);
  refresh();
  c.advance(400);
  assert.equal(runs, 1);
});
