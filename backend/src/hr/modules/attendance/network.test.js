const test = require('node:test');
const assert = require('node:assert');
const N = require('./network');

// Office WiFi is known by its public address (asked 2026-12-17).
test('addresses are cleaned and keyed', () => {
  assert.strictEqual(N.clean('::ffff:49.36.112.20'), '49.36.112.20');
  assert.strictEqual(N.clean('49.36.112.20:51234'), '49.36.112.20');
  assert.strictEqual(N.clean('hello'), '');
  assert.strictEqual(N.networkKey('49.36.112.20'), '49.36.112.20');
  // IPv6: every device has its own address, the office shares the first four blocks.
  assert.strictEqual(N.networkKey('2405:201:5c0a:a1b2:1111:2222:3333:4444'), 'v6:2405:0201:5c0a:a1b2');
  assert.strictEqual(N.networkKey('2405:201:5c0a:a1b2::9'), 'v6:2405:0201:5c0a:a1b2');
  assert.strictEqual(N.networkKey('2405:201::1'), 'v6:2405:0201:0000:0000');
});

test('two phones on one office WiFi match the same network', () => {
  const networks = [{ key: '49.36.112.20', name: 'Office WiFi 1' }, { key: 'v6:2405:0201:5c0a:a1b2', name: 'Office WiFi 2' }];
  assert.strictEqual(N.matchNetwork('49.36.112.20', networks)?.name, 'Office WiFi 1');
  assert.strictEqual(N.matchNetwork('2405:201:5c0a:a1b2:aaaa::1', networks)?.name, 'Office WiFi 2');
  assert.strictEqual(N.matchNetwork('2405:201:5c0a:a1b2:bbbb::2', networks)?.name, 'Office WiFi 2');
  assert.strictEqual(N.matchNetwork('106.210.1.1', networks), null);
});

test('the address of a request: proxy header only when the connection comes from a proxy', () => {
  const req = (remote, headers = {}) => ({ socket: { remoteAddress: remote }, headers });
  // Through our own proxy (private connection): the last x-forwarded-for entry.
  assert.strictEqual(N.clientIp(req('127.0.0.1', { 'x-forwarded-for': '1.1.1.1, 49.36.112.20' })), '49.36.112.20');
  assert.strictEqual(N.clientIp(req('::ffff:10.0.0.5', { 'x-forwarded-for': '49.36.112.20' })), '49.36.112.20');
  // Straight from the internet: a typed header is not believed.
  assert.strictEqual(N.clientIp(req('106.210.1.1', { 'x-forwarded-for': '49.36.112.20' })), '106.210.1.1');
  assert.strictEqual(N.clientIp(req('127.0.0.1')), '127.0.0.1');
  assert.ok(N.isPrivate('192.168.1.5') && N.isPrivate('127.0.0.1') && !N.isPrivate('49.36.112.20'));
});
