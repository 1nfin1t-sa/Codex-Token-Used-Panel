'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { crc32 } = require('node:zlib');
const { once } = require('node:events');
const { createInterface } = require('node:readline');
const { sandbox, header, thread, turn, write, marker } = require('./fixture');
const { build, files, source, filename, version } = require('../../tools/package');

function extract(root) {
  const data = build();
  assert.ok(data.equals(build()));
  assert.equal(filename, 'codex-token-used-panel-' + version + '.zip');
  const folder = 'plugins/usage-local-v1';
  const runtime = fs.readdirSync(path.resolve(__dirname, '../..', folder), { recursive: true, withFileTypes: true })
    .filter(x => x.isFile()).map(x => path.relative(path.resolve(__dirname, '../..'), path.join(x.parentPath, x.name)).split(path.sep).join('/'));
  assert.deepEqual([...runtime, 'LICENSE', 'README.md', 'THIRD_PARTY_NOTICES.md', '.agents/plugins/marketplace.json'].sort(), files);
  assert.equal(new Set(files).size, files.length);
  let at = 0;
  for (const expected of files) {
    assert.equal(data.readUInt32LE(at), 0x04034b50);
    const start = at + 30 + data.readUInt16LE(at + 26);
    const name = data.toString('utf8', at + 30, start);
    assert.equal(name, expected);
    assert.doesNotMatch(name, /(^\/|\\|:|\.\.|\.git|node_modules|\.sqlite|\.jsonl|\.zip)/);
    const bytes = data.subarray(start, start + data.readUInt32LE(at + 18));
    assert.equal(crc32(bytes), data.readUInt32LE(at + 14));
    assert.ok(source(name).equals(bytes));
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), bytes, { flag: 'wx' });
    at = start + bytes.length;
  }
  assert.equal(data.readUInt32LE(at), 0x02014b50);
  assert.equal(data.readUInt32LE(data.length - 22), 0x06054b50);
  assert.equal(data.readUInt32LE(data.length - 6), at);
}

test('standalone ZIP, manifests, stdio discovery, rendering and isolated indexing', { timeout: 20000 }, async t => {
  const box = sandbox();
  const root = path.join(box.root, 'local 安裝');
  t.after(() => box.close());
  extract(root);
  const json = name => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
  const catalog = json('.agents/plugins/marketplace.json');
  assert.equal(catalog.name, 'local-usage-v1');
  const [{ source, name }] = catalog.plugins;
  assert.equal(name, 'usage-local-v1');
  assert.equal(source.path, './plugins/' + name);
  const cwd = path.join(root, source.path);
  const read = f => json(path.join(source.path, f));
  const pkg = read('package.json');
  assert.equal(pkg.version, version);
  assert.equal(pkg.engines.node, '>=24');
  const compat = read('.codex-plugin/plugin.json');
  assert.equal(compat.mcpServers, './.mcp.json');
  for (const manifest of [read('plugin.json'), compat]) {
    assert.equal(manifest.name, name);
    assert.equal(manifest.version, pkg.version);
    assert.equal(manifest.license, 'MIT');
  }
  for (const f of ['.mcp.json', 'mcp.json']) {
    const spec = read(f).mcpServers[name];
    assert.equal(spec.type, 'stdio');
    assert.equal(spec.command, 'node');
    assert.deepEqual(spec.args, ['--no-warnings', './' + pkg.main]);
    assert.equal(spec.cwd, f.startsWith('.') ? '.' : '$' + '{PLUGIN_ROOT}');
  }
  write(box.home, 'sample', [header(), ...turn()]);
  const probe = spawnSync(process.execPath, ['-e', [
    "const loc = require('./lib/paths').locations()",
    "const path = require('node:path')",
    "const rel = path.relative(process.env.USERPROFILE, loc.file)",
    "if (path.isAbsolute(rel) || rel.startsWith('..')) process.exit(2)"
  ].join(';')], { cwd, env: box.env, windowsHide: true, stdio: 'ignore' });
  assert.equal(probe.status, 0, 'Worker must resolve an isolated local home and index');
  const child = spawn(process.execPath, read('mcp.json').mcpServers[name].args,
    { env: box.env, cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const exit = once(child, 'exit');
  const next = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let serial = 0;
  async function request(method, params = {}) {
    const id = ++serial;
    child.stdin.write(JSON.stringify({ id, method, params, jsonrpc: '2.0' }) + '\n');
    const reply = JSON.parse((await next.next()).value);
    assert.equal(reply.id, id);
    assert.equal(reply.error, undefined);
    return reply.result;
  }
  try {
    assert.equal((await request('initialize', { protocolVersion: '2025-11-25' })).serverInfo.version, pkg.version);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    const tools = (await request('tools/list')).tools;
    assert.deepEqual(tools.map(x => x.name), ['open_usage_panel', 'read_usage_view']);
    for (const x of tools) assert.deepEqual(x._meta.ui.visibility, ['app']);
    const [{ uri }] = (await request('resources/list')).resources;
    const [resource] = (await request('resources/read', { uri })).contents;
    assert.ok(resource.text.includes('data-ui-version="' + pkg.version + '" data-ui-build="' + pkg.build + '"'));
    assert.match(resource.text, /<style>/);
    assert.match(resource.text, /<script>/);
    assert.doesNotMatch(resource.text, /<script[^>]+src=|<link |fetch\(|XMLHttpRequest|WebSocket/);
    assert.deepEqual(resource._meta.ui.csp, { connectDomains: [], resourceDomains: [] });
    assert.deepEqual((await request('tools/call', { name: tools[0].name })).content, []);
    const readView = args => request('tools/call', { name: tools[1].name,
      arguments: { range: 'all', page: 1, ...args }, _meta: { threadId: thread } });
    let result;
    for (let retry = 0; retry < 8 && !result?._meta.view.ready; retry++) result = await readView({});
    const view = result._meta.view;
    assert.equal(view.ready, true, 'Expected a ready synthetic view, phase ' + (view.phase || 'unspecified'));
    assert.deepEqual(result.content, []);
    assert.equal(view.initialProject, view.projects[0].project);
    assert.equal(view.summary.total_tokens, 1500);
    assert.equal(view.speed.latest.tps, 50);
    assert.equal(view.engine, pkg.version);
    assert.equal(view.bridgeVersion, pkg.version);
    assert.equal(view.speed.version, pkg.version);
    assert.equal(view.bridgeBuild, pkg.build);
    assert.equal(view.workerBuild, pkg.build);
    assert.equal(view.compatibility.plugin, pkg.version);
    assert.equal(view.compatibility.build, pkg.build);
    const detail = await readView({ open: view.groups[0].key, calculation: 'legacy' });
    assert.equal(detail._meta.view.detail.items[0].speed.method, 'S3');
    assert.ok(!JSON.stringify(detail).includes(marker));
    assert.ok(!JSON.stringify(detail).includes(thread));
    assert.ok(fs.readdirSync(box.root, { recursive: true }).some(s => path.basename(s) === 'index.sqlite'));
  } finally {
    child.stdin.end();
    const guard = setTimeout(() => child.kill(), 3000);
    const [code] = await exit;
    clearTimeout(guard);
    assert.equal(code, 0);
  }
});
