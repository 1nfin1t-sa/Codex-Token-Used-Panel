'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { sandbox, header, usage, row, write, base } = require('./fixture');
const { openIndex, indexer } = require('../../plugins/usage-local-v1/lib/indexer');
const { query } = require('../../plugins/usage-local-v1/lib/query');

test('a real zero, no matching requests and a missing counter are different', async t => {
  const box = sandbox();
  const db = openIndex(join(box.root, 'sample.sqlite'));
  const feed = indexer(db, box.home);
  t.after(() => { feed.close(); db.close(); box.close(); });
  const record = (model, u) => row(base + 2000, 'token_usage_record', { response_id: 'id-' + model, model, usage: u });
  const partial = usage(40, 20, 10, 3);
  delete partial.cached_input_tokens;
  write(box.home, 'checks', [header(), record('zero', usage(0, 0, 0, 0)), record('partial', partial)]);
  await feed.drain();
  const view = model => query(db, { range: 'all', model });
  assert.equal(view('zero').summary.n, 1);
  assert.equal(view('zero').summary.total_tokens, 0);
  assert.equal(view('zero').summary.rate, null);
  assert.equal(view('no-match').summary.n, 0);
  assert.equal(view('partial').summary.total_tokens, 50);
  assert.equal(view('partial').summary.rate, null);
  assert.equal(view('partial').summary.cached_input_tokens, null);
  assert.ok(view('partial').compatibility.notices.some(x => x.code === 'record'));
});

test('diagnostic reference and visible code paths agree', () => {
  const files = ['lib/compatibility.js', 'public/ui.js'].map(name =>
    readFileSync(join(__dirname, '../../plugins/usage-local-v1', name), 'utf8'));
  const doc = readFileSync(join(__dirname, '../../docs/diagnostics.md'), 'utf8');
  const pairs = [...files[0].matchAll(/add\([^,\n]+,'([a-z]+)','([^']+)'/g),
    ...files[1].matchAll(/code:'([a-z]+)',title:'([^']+)'/g)];
  assert.ok(pairs.length > 10);
  for (const [, code, title] of pairs) assert.ok(doc.includes('| ' + code + ' | ' + title + ' |'), code);
  assert.equal(doc.split('\n').filter(x => /^\| [a-z]+ \|/.test(x)).length, pairs.length);
});
