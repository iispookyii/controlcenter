const test = require('node:test');
const assert = require('node:assert/strict');
const { summarizeBloggerRuns } = require('../api/_blogger_history');

const chunk = (index, outcome, overrides = {}) => ({
  kind: 'Blogger update chunk', batchRunId: 'run_123456', chunkIndex: index,
  program: 'NCB', batch: '153', actor: 'admin@example.com', startedAt: `2026-01-01T00:00:0${index}Z`,
  state: outcome ? 'finished' : 'in progress', before: { skipped: [{ row: 9, reason: 'no poster' }] }, outcome,
  ...overrides
});

test('batch summary uses contiguous durable chunks and does not add repeated skip snapshots', () => {
  const summary = summarizeBloggerRuns([
    chunk(1, { updated: 1, processed: 1, remaining: 0, results: [{ row: 3, status: 'UPDATED' }] }),
    chunk(0, { updated: 1, processed: 1, remaining: 1, results: [{ row: 2, status: 'UPDATED' }] })
  ])[0];
  assert.equal(summary.state, 'finished');
  assert.equal(summary.counts.updated, 2);
  assert.equal(summary.results.length, 2);
  assert.equal(summary.initialSkipped.length, 1);
});

test('missing chunks, interrupted chunks and remaining pages are never called finished', () => {
  for (const chunks of [
    [chunk(1, { remaining: 0 })],
    [chunk(0, { remaining: 1 })],
    [chunk(0, { remaining: 1 }), chunk(1, null)],
    [chunk(0, { remaining: 1 }), chunk(0, { remaining: 0 })]
  ]) assert.match(summarizeBloggerRuns(chunks)[0].state, /incomplete or uncertain/);
  const pending = chunk(1, null, { before: { selectedPages: [{ row: 5, name: 'Student' }] } });
  const uncertain = summarizeBloggerRuns([chunk(0, { remaining: 1 }), pending])[0];
  assert.equal(uncertain.uncertain[0].name, 'Student');
  assert.match(uncertain.uncertain[0].reason, /outcome not recorded/);
  const failed = summarizeBloggerRuns([chunk(0, { errors: 1, remaining: 0 })])[0];
  assert.match(failed.state, /finished with errors/);
});

test('normal Phase 3 history preserves QR generation and review separately from page errors', () => {
  const summary = summarizeBloggerRuns([
    chunk(0, {created:1, published:1, qr:1, processed:1, remaining:1, results:[{row:2,status:'CREATED',qrCreated:true}]}),
    chunk(1, {updated:1, qrErrors:1, processed:1, remaining:0, results:[{row:3,status:'UPDATED',qrError:'Drive could not scan the QR'}]})
  ])[0];
  assert.equal(summary.state, 'finished with QR review — inspect');
  assert.deepEqual({created:summary.counts.created,published:summary.counts.published,qr:summary.counts.qr,qrErrors:summary.counts.qrErrors,errors:summary.counts.errors}, {created:1,published:1,qr:1,qrErrors:1,errors:0});
  assert.equal(summary.results[1].qrError, 'Drive could not scan the QR');
});

test('unrelated scopes and actors are not merged even when identifiers collide', () => {
  const list = [chunk(0, { remaining: 0 }), chunk(0, { remaining: 0 }, { batch: '154' }), chunk(0, { remaining: 0 }, { actor: 'other@example.com' })];
  assert.equal(summarizeBloggerRuns(list).length, 3);
  assert.deepEqual(summarizeBloggerRuns([{ kind: 'Blogger update chunk', outcome: null }]), []);
});
