'use strict';
// All sessions, times, identifiers, paths, index files and log messages are synthetic.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { zstdCompressSync: pack } = require('node:zlib');
const { base, thread, row, header, usage, turn, write, lines, sandbox, marker } = require('./fixture');
const { indexer, openIndex } = require('../../plugins/usage-local-v1/lib/indexer');
const { query } = require('../../plugins/usage-local-v1/lib/query');
const source = require('../../plugins/usage-local-v1/lib/source');

function setup(t) {
  const box = sandbox();
  const db = openIndex(path.join(box.root, 'sample.sqlite'));
  const feed = indexer(db, box.home);
  t.after(() => { feed.close(); db.close(); box.close(); });
  const view = (args = {}, now = Date.now()) => query(db, { range: 'all', ...args }, new Date(now));
  async function check(total) {
    const result = await feed.drain();
    assert.equal(result.errors, 0);
    assert.equal(view().summary.total_tokens, total);
    return result;
  }
  return { ...box, db, feed, view, check };
}
const codes = v => v.compatibility.notices.map(x => x.code);

test('Node built-ins, compressed archive, recovery of tokens and S3 timing', async t => {
  assert.ok(source.supported());
  assert.equal(typeof require('node:worker_threads').Worker, 'function');
  assert.equal(typeof require('node:stream/promises').pipeline, 'function');
  const f = setup(t);
  const zip = path.join(f.home, 'archived_sessions', 'rollout-only.jsonl.zst');
  const text = lines([header(), ...turn()]);
  fs.writeFileSync(zip, pack(text));
  const first = await f.check(1500);
  assert.equal(first.sources.archived, 1);
  assert.equal(f.view().speed.latest.tps, 50);
  assert.equal((await f.check(1500)).decodes, first.decodes);
  const spill = await source.decode(zip, f.root, { memory: 1 });
  try {
    assert.ok(spill.disk > 0);
    const buf = Buffer.alloc(spill.length);
    source.readSync(spill, buf, 0, buf.length, 0);
    assert.equal(buf.toString(), text);
  } finally { spill.dispose(); }
  await assert.rejects(source.decode(zip, f.root, { limit: 12 }), { kind: 'limit' });
});

test('paired sources, conversion, moves, disappearance, recheck and return', async t => {
  const f = setup(t);
  const plain = write(f.home, 'switch', [header(), ...turn()]);
  await f.check(1500);
  const original = fs.readFileSync(plain);
  const zip = plain + '.zst';
  fs.writeFileSync(zip, pack(original));
  assert.equal((await f.check(1500)).sources.duplicates, 1);
  fs.unlinkSync(plain);
  await f.check(1500);
  const moved = path.join(f.home, 'archived_sessions', path.basename(zip));
  fs.renameSync(zip, moved);
  await f.check(1500);
  fs.unlinkSync(moved);
  assert.ok((await f.feed.drain()).errors > 0);
  assert.equal(f.view().summary.total_tokens, 1500);
  fs.writeFileSync(plain, original);
  f.feed.recheck();
  await f.check(1500);
  assert.equal(f.view().speed.filtered.n, 1);
  assert.equal(f.db.prepare('SELECT count(*) n FROM cursors').get().n, 1);
});

for (const [name, bytes] of [
  ['corrupt', Buffer.from('invalid stream')], ['truncated', pack('test').subarray(0, 3)],
  ['incomplete line', pack(lines([header()]) + '{"type":')]
]) test('unreadable compressed source and successful retry · ' + name, async t => {
  const f = setup(t);
  const zip = path.join(f.home, 'sessions', 'rollout-bad.jsonl.zst');
  fs.writeFileSync(zip, bytes);
  assert.ok((await f.feed.drain()).errors);
  assert.ok(codes(f.view()).includes('source'));
  assert.equal(f.view().summary.n, 0);
  fs.writeFileSync(zip, pack(lines([header(), ...turn()])));
  f.feed.recheck();
  await f.check(1500);
  assert.ok(!codes(f.view()).includes('source'));
});

test('unknown shape, repeated missing fields and oversized line keep earlier usage', async t => {
  const f = setup(t);
  const p = write(f.home, 'formats', [header(), ...turn()]);
  await f.check(1500);
  fs.appendFileSync(p, lines([row(base, 'future_usage', { usage: usage(20, 4, 3, 1) }),
    ...Array.from({ length: 3 }, (_, i) => row(base, 'token_usage_record',
      { response_id: 'broken-' + i, usage: null }))]));
  await f.feed.drain();
  assert.ok(codes(f.view()).includes('format'));
  assert.ok(codes(f.view()).includes('blocked'));
  fs.appendFileSync(p, lines([{ type: 'unrecognized', payload: 'x'.repeat(4 * 1024 * 1024) }]));
  const status = await f.feed.drain();
  assert.ok(status.bad > 0);
  assert.equal(f.view().summary.total_tokens, 1500);
  assert.ok(!JSON.stringify(f.view()).includes(marker));
});

test('unmatched activity needs distinct completed turns and a grace period', async t => {
  const f = setup(t);
  const activity = [0, 1, 2].flatMap(i => turn({ name: 'sample-' + i, at: base + i * 30000 })
    .filter(x => x.type !== 'token_usage_record'));
  write(f.home, 'quiet', [header(), ...activity]);
  await f.feed.drain();
  assert.ok(!codes(f.view()).includes('silent'));
  const later = f.view({}, Date.now() + 180000);
  assert.ok(codes(later).includes('silent'));
  assert.equal(later.summary.n, 0);
});

const guardian = { parent_turn_id: 'example', model: 'demo-review', incomplete_error: false };
const amounts = usage(40, 10, 10, 4);
const completion = (extra = {}) => row(base + 8200, 'event_msg', { type: 'raw_response_completed',
  response_id: 'review-once', guardian, token_usage: amounts, ...extra });
function review(f, ...events) {
  const h = header();
  h.payload.cli_version = '0.178.0';
  return write(f.home, 'approval', [h, ...turn({ finish: false }), ...events]);
}

test('one verified Guardian request, no invented timing, later authoritative replacement', async t => {
  const f = setup(t);
  const p = review(f, completion(), completion(), ...turn().slice(-1));
  await f.check(1550);
  const v = f.view();
  assert.equal(v.compatibility.accounting.recovered, 1);
  assert.equal(v.summary.n, 2);
  assert.equal(v.speed.filtered.n, 1);
  assert.equal(f.view({ model: 'demo-review' }).summary.total_tokens, 50);
  assert.equal(f.view({ model: 'demo-large' }).summary.total_tokens, 1500);
  assert.equal(f.view({ model: 'demo-large' }).compatibility.accounting.recovered, 1);
  fs.appendFileSync(p, lines([row(base + 8300, 'token_usage_record', {
    response_id: 'review-once', model: guardian.model, usage: amounts, thread_id: thread, turn_id: 'example' })]));
  await f.check(1550);
  assert.equal(f.view().compatibility.accounting.recovered, 0);
  assert.equal(f.view().summary.n, 2);
});

test('conflicting identities are diagnosed even outside the current filter', async t => {
  const f = setup(t);
  review(f, completion(), completion({ token_usage: usage(41, 10, 10, 4) }));
  await f.check(1500);
  assert.ok(codes(f.view({ model: 'no-match' })).includes('identity'));
  assert.equal(f.view().compatibility.accounting.conflicts, 1);
});

for (const [name, patch] of [
  ['unknown parent', { guardian: { ...guardian, parent_turn_id: 'other' } }],
  ['missing model', { guardian: { ...guardian, model: '' } }],
  ['bad time', {}], ['unverified owner', { thread_id: 'other' }],
  ['missing id', { response_id: null }], ['invalid counters', { token_usage: usage(5, 7, 3, 0) }],
  ['incomplete review', { guardian: { ...guardian, incomplete_error: true } }]
]) test('reject a completion with ' + name, async t => {
  const f = setup(t);
  const event = completion(patch);
  if (name === 'bad time') delete event.timestamp;
  review(f, event);
  await f.check(1500);
  assert.equal(f.view().compatibility.accounting.recovered, 0);
  assert.equal(f.view().summary.n, 1);
});
