const test = require('node:test');
const assert = require('node:assert/strict');
const supa = require('../api/_supabase');
const lock = require('../api/_lock');

test('local lease renewal extends a live lease but cannot revive an expired or replaced one', async () => {
  const enabled = supa.enabled, clock = Date.now;
  let now = 100000;
  supa.enabled = () => false;
  Date.now = () => now;
  try {
    const first = await lock.acquire('renew-test', 100);
    now += 80;
    assert.equal(await first.renew(), true);
    now += 80;
    assert.equal((await lock.acquire('renew-test', 100)).ok, false);
    now += 20;
    assert.equal(await first.renew(), false);
    const second = await lock.acquire('renew-test', 100);
    assert.equal(second.ok, true);
    assert.equal(await first.renew(), false);
    await first.release();
    assert.equal((await lock.acquire('renew-test', 100)).ok, false);
    await second.release();
  } finally { supa.enabled = enabled; Date.now = clock; }
});

test('remote renewal checks ownership and timestamp and fails on a lost race', async () => {
  const enabled = supa.enabled, request = supa.request, clock = Date.now;
  let now = 100000, stamp = new Date(now).toISOString();
  const calls = [];
  supa.enabled = () => true;
  Date.now = () => now;
  supa.request = async (query, options = {}) => {
    calls.push({ query, options });
    if (options.method === 'POST') return [{}];
    if (options.method === 'PATCH') return [];
    return [{ updated_at: stamp }];
  };
  try {
    const held = await lock.acquire('remote-renew-test', 100);
    now += 50;
    assert.equal(await held.renew(), false);
    const patch = calls.find(call => call.options.method === 'PATCH');
    assert.match(patch.query, /data->>owner=eq\./);
    assert.match(patch.query, /updated_at=eq\./);
    now += 50;
    const count = calls.length;
    assert.equal(await held.renew(), false);
    assert.equal(calls.length, count + 1, 'expired lease must not be patched');
  } finally { supa.enabled = enabled; supa.request = request; Date.now = clock; }
});
