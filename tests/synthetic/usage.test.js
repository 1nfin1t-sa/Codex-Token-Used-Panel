'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { sandbox, base, thread, marker, row, header, usage, lines, write, turn, segmented, demo } = require('./fixture');
const lib = name => require('../../plugins/usage-local-v1/lib/' + name);
const { openIndex, indexer } = lib('indexer');
const { calculate, query, speedStats } = lib('query');
const { candidate, choose, union } = lib('hybrid');
const { estimate } = lib('metrics');
const { normalizeUsage, alias } = lib('session-parser');
const diag = lib('diagnostic');

function setup(t) {
  const box = sandbox();
  const file = path.join(box.root, 'synthetic.sqlite');
  const db = openIndex(file);
  const feed = indexer(db, box.home);
  t.after(() => { feed.close(); db.close(); box.close(); });
  function tick() {
    const status = feed.tick(true);
    assert.equal(status.errors, 0);
    return status;
  }
  const view = (args = {}) => query(db, { range: 'all', ...args });
  return { ...box, db, file, tick, view };
}
const counts = [[1200, 900, 300, 100, 6000], [900, 450, 160, 60, 4000]];

test('subsets, zero input and nested counter compatibility', () => {
  const a = calculate(usage(1200, 900, 300, 100));
  assert.deepEqual([a.uncached, a.nonreason, a.total_tokens, a.rate], [300, 200, 1500, 0.75]);
  assert.equal(calculate(usage(0, 0, 1, 0)).rate, null);
  assert.equal(calculate(usage(1, 2, 3, 4)).nonreason, null);
  assert.equal(normalizeUsage({ input_tokens_details: { cached_tokens: 3 } }).cached_input_tokens, 3);
});

test('recorded total survives a discrepancy with a warning', t => {
  const { home, tick, view } = setup(t);
  const rows = turn();
  rows.at(-2).payload.usage.total_tokens = 1444;
  write(home, 'warning', [header(), ...rows]);
  tick();
  assert.deepEqual([view().summary.total_tokens, view().summary.warnings], [1444, 1]);
});

test('empty sources, interrupted write, incremental resume, no replay on archive move', t => {
  const { home, tick, view } = setup(t);
  tick();
  assert.equal(view().summary.n, 0);
  assert.equal(view().speed.evidence.state, 'Unavailable');
  const rows = turn();
  const file = write(home, 'one', [header(), ...rows.slice(0, -2)]);
  const tail = lines(rows.slice(-2));
  fs.appendFileSync(file, tail.slice(0, 25));
  tick();
  assert.equal(view().summary.n, 0);
  fs.appendFileSync(file, tail.slice(25));
  assert.equal(tick().bytes, Buffer.byteLength(tail));
  assert.equal(view().summary.n, 1);
  assert.equal(tick().bytes, 0);
  fs.renameSync(file, path.join(home, 'archived_sessions', path.basename(file)));
  tick();
  assert.equal(view().summary.n, 1);
  assert.equal(view().speed.filtered.tps, 50);
});

test('ledger wins over mirrors, duplicated response and inherited subagent records', t => {
  const { home, tick, view } = setup(t);
  const rows = turn();
  const info = { last_token_usage: usage(1200, 900, 300, 100), total_token_usage: usage(2400, 1800, 600, 200) };
  const counter = row(base + 8100, 'event_msg', { type: 'token_count', turn_id: 'example', info });
  write(home, 'one', [header(), ...rows.slice(0, -1), rows.at(-2), counter, rows.at(-1)]);
  const child = header('child');
  Object.assign(child.payload, { parent_thread_id: thread, subagent_history_start_ordinal: 2 });
  write(home, 'child', [child, counter, rows.at(-2), ...turn({ id: 'child', name: 'own' })]);
  const status = tick();
  assert.equal(status.inherited, 2);
  assert.equal(view().summary.total_tokens, 3000);
  assert.equal(view().summary.n, 2);
});

test('legacy-only counter preserves last usage, never adds cumulative values', t => {
  const { home, tick, view } = setup(t);
  const info = { last_token_usage: usage(80, 60, 10, 2), total_token_usage: usage(900, 600, 200, 20) };
  const event = row(base, 'event_msg', { type: 'token_count', info });
  write(home, 'old', [header(), event, event]);
  tick();
  assert.equal(view().summary.total_tokens, 90);
  assert.equal(view().speed.filtered.n, 0);
});

test('project auto-selection, explicit all, local dates, model, paging and detail', t => {
  const { home, db, tick, view } = setup(t);
  demo(home);
  tick();
  const all = view();
  assert.deepEqual([all.summary.n, all.projects.length, all.count.turns], [30, 3, 18]);
  const project = all.projects.find(p => p.label === 'Example Project').project;
  const pick = lib('snapshots').snapshots(db);
  const auto = alias('example-project-0');
  assert.equal(pick({ range: 'all' }, new Date(base), auto).initialProject, project);
  assert.equal(pick({ range: 'all', project: '' }, new Date(base), auto).summary.n, 30);
  assert.equal(view({ project, model: 'demo-large' }).summary.n, 5);
  const d = new Date(base);
  const date = [d.getFullYear(), '05', String(d.getDate()).padStart(2, '0')].join('-');
  assert.equal(view({ project, range: 'custom', from: date, to: date }).summary.n, 1);
  assert.equal(view({ page: 0 }).groups.length, 0);
  assert.equal(view({ page: 2 }).speed.filtered.n, 30);
  assert.equal(view({ open: all.groups[0].key }).detail.items.length, 1);
  assert.equal(all.speed.ten.n, 10);
  assert.equal(all.speed.latest.n, 1);
  assert.equal(view({ calculation: 'legacy' }).speed.filtered.n, 15);
});

test('S3 priority, later S6 and weighted request rates', t => {
  const { home, tick, view } = setup(t);
  write(home, 'two', [header(), ...turn({ counts })]);
  tick();
  const a = view().speed;
  assert.deepEqual([a.mix.both, a.mix.S3, a.mix.S6], [1, 1, 1]);
  assert.deepEqual([a.latest.tps, a.ten.tps, a.filtered.tps], [40, 46, 46]);
  assert.equal(a.turns.last.tps, 46);
  assert.equal(view({ calculation: 'legacy' }).speed.filtered.tps, 50);
  assert.equal(choose({ msGen: 3000, kind: 'assistant end', output: 90 }, { ms: 1000 }).method, 'S3');
});

test('S3 rejects short, reversed, late, unsafe and overlapping observations', () => {
  const t = { start: 0, finish: 9000, elapsed: 9000, wait: 2000, status: 'task_complete' };
  const r = { at: 8100, output: 300, identified: 1, turn: 'demo', endpoint: 8000, kind: 'assistant end' };
  assert.equal(estimate(t, r, 1).tps, 50);
  for (const patch of [{ unsafe: 1 }, { toolAt: 5000 }, { endpoint: 6999 },
    { endpoint: 8200 }, { at: 2250, endpoint: 2200 }, { kind: 'reasoning' }]) {
    assert.equal(typeof estimate(t, { ...r, ...patch }, 1), 'string');
  }
  for (const patch of [{ elapsed: 9100 }, { status: 'turn_aborted' }, { wait: null }]) {
    assert.equal(typeof estimate({ ...t, ...patch }, r, 1), 'string');
  }
});

test('half-open union counts overlaps once, preserves gaps and rejects tool overlap', () => {
  const a = union([[1500, 2000], [0, 1000], [500, 1200]]);
  assert.deepEqual([a.ms, a.gap, a.overlap], [1700, 300, 500]);
  const scope = { file: 'demo', thread, turn: 't' };
  const clock = { ...scope, start: 0, finish: 3000, elapsed: 3000, status: 'task_complete' };
  const r = { ...scope, id: 'r', identified: 1, output: 80, reasoning: 0, at: 2100 };
  const item = { ...scope, item: 'a', begin: 500, stop: 2000, tokens: 80, type: 'AgentMessage' };
  assert.equal(candidate(clock, r, [item]).ms, 1500);
  assert.equal(candidate(clock, r, [item], { executions: [{ begin: 1700, stop: 2500 }] }).ms, null);
  assert.equal(candidate(clock, r, [{ ...item, tokens: 60 }]).ms, null);
});

test('recovery requires complete compaction evidence and excludes its duration', t => {
  const { home, tick, view } = setup(t);
  const rows = turn({ counts, compact: true });
  write(home, 'compact', [header(), ...rows]);
  tick();
  assert.equal(view().speed.mix.recovered, 1);
  assert.equal(view().speed.filtered.tps, 46);
  // Replacing a committed prefix now preserves the prior data and raises a conflict.
  // Exercise the incomplete clock independently in a clean index.
  const incomplete = setup(t);
  write(incomplete.home, 'compact', [header(), ...rows.filter(r => r.payload.item?.type !== 'ContextCompaction')]);
  incomplete.tick();
  assert.equal(incomplete.view().speed.mix.recovered, 0);
  assert.equal(incomplete.view().summary.n, 2);
});

test('pending, skipped requests, output coverage and denominator', t => {
  const { home, tick, view } = setup(t);
  write(home, 'open', [header(), ...turn({ finish: false })]);
  tick();
  assert.equal(view().speed.latest.quality, 'pending');
  const sample = { ms: base, kind: 'assistant end', output_tokens: 300, msGen: 6000 };
  const s = speedStats([{ ms: base + 2, output_tokens: 40, reason: 'Pending' },
    { ...sample, ms: base + 1, output_tokens: 160, msGen: 4000, kind: 'Segmented tool timing' }, sample]);
  assert.deepEqual([s.latest.skipped, s.filtered.n, s.n, s.filtered.tps], [1, 2, 3, 46]);
  assert.equal(s.filtered.tokens / s.totalOutput, 0.92);
});

test('S7 requires one verified Windows custom call, independent facts and a result', t => {
  const { home, db, tick, view, file } = setup(t);
  const trace = segmented();
  trace.logs(home);
  write(home, 'tool', trace.rows);
  tick();
  const k = Object.values(db.prepare('SELECT file,thread,turn FROM clockTurns').get());
  const proc = lib('reconcile').processor(db);
  const win = proc.run(k, false, 'win32')[0];
  assert.equal(win.method, 'S7');
  assert.deepEqual([win.ns, win.proof.gap, win.proof.tool], [4e9, 5e8, 2.5e9]);
  assert.equal(proc.run(k, false, 'darwin')[0].method, undefined);
  assert.equal(view().speed.filtered.tps, process.platform === 'win32' ? 40 : null);
  assert.equal(view({ calculation: 'legacy' }).speed.filtered.n, 0);
  for (const name of [file, file + '-wal', file + '-shm']) {
    if (!fs.existsSync(name)) continue;
    const bytes = fs.readFileSync(name);
    for (const value of [marker, 'demo-response', 'demo-process', 'demo-call', '/examples/']) {
      assert.equal(bytes.includes(Buffer.from(value)), false);
    }
  }
  db.exec("DELETE FROM logFact32 WHERE kind='receipt'");
  assert.equal(proc.run(k, false, 'win32')[0].method, undefined);
});

for (const scenario of ['function_call', 'parallel', 'drift', 'overlap', 'missing result']) {
  test('S7 declines ' + scenario, t => {
    const { home, db, tick } = setup(t);
    const { rows, logs, facts } = segmented(scenario === 'function_call' ? scenario : undefined);
    if (scenario === 'parallel') rows.splice(4, 0, structuredClone(rows[4]));
    if (scenario === 'drift') facts[0][0] += 4;
    if (scenario === 'overlap') facts[4][0] -= 300;
    if (scenario === 'missing result') rows.splice(-2, 1);
    logs(home);
    write(home, 'blocked', rows);
    tick();
    const k = Object.values(db.prepare('SELECT file,thread,turn FROM clockTurns').get());
    assert.equal(lib('reconcile').processor(db).run(k, false, 'win32')[0].method, undefined);
  });
}

test('diagnostic fallback, rotation, idempotent projection and retention', t => {
  const { db, home } = setup(t);
  const fake = new DatabaseSync(path.join(home, 'logs.sqlite'));
  fake.exec('CREATE TABLE logs(id INTEGER PRIMARY KEY)');
  fake.close();
  assert.equal(diag.collect(db, home).status, 'Unsupported schema');
  const s = segmented();
  s.logs(home, '_1');
  assert.equal(diag.collect(db, home).inserted, 5);
  assert.equal(diag.collect(db, home).inserted, 0);
  s.logs(home, '_2', [s.facts[0]]);
  assert.equal(diag.collect(db, home).scanned, 1);
  db.exec("UPDATE logFact32 SET pinned=1 WHERE kind='run'");
  assert.equal(diag.collect(db, home, { now: Date.now() + diag.ttl + 5000 }).expired, 4);
  assert.equal(db.prepare('SELECT count(*) n FROM logFact32').get().n, 1);
});
