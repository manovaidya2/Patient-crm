const { test } = require('node:test');
const assert = require('node:assert/strict');
const { leadingTrailing } = require('./throttle');

const clock = () => {
  let time = 1000;
  let pending = null;
  return {
    now: () => time,
    setTimer: (fn, wait) => { pending = { fn, at: time + wait }; return { unref() {} }; },
    // Moves the time on and runs the timer when it is due.
    move: (ms) => { time += ms; if (pending && pending.at <= time) { const { fn } = pending; pending = null; fn(); } },
    waiting: () => Boolean(pending),
  };
};

test('a single call runs at once', () => {
  const c = clock();
  let runs = 0;
  const signal = leadingTrailing(() => { runs += 1; }, 15000, c);
  signal();
  assert.equal(runs, 1);
  assert.equal(c.waiting(), false);
});

test('calls inside the wait are joined into one run at its end', () => {
  const c = clock();
  let runs = 0;
  const signal = leadingTrailing(() => { runs += 1; }, 15000, c);
  signal();
  c.move(2000); signal();
  c.move(2000); signal();
  c.move(2000); signal();
  assert.equal(runs, 1, 'only the first one ran so far');
  c.move(8999);
  assert.equal(runs, 1, 'still inside the 15 seconds');
  c.move(1);
  assert.equal(runs, 2, 'the last change is told when the wait is over');
});

test('after a quiet time the next call runs at once again', () => {
  const c = clock();
  let runs = 0;
  const signal = leadingTrailing(() => { runs += 1; }, 15000, c);
  signal();
  c.move(15000);
  signal();
  assert.equal(runs, 2);
  c.move(1000); signal();
  c.move(14000);
  assert.equal(runs, 3, 'the joined run counts as the last run for the next wait');
  c.move(5000); signal();
  assert.equal(runs, 3);
  c.move(10000);
  assert.equal(runs, 4);
});
