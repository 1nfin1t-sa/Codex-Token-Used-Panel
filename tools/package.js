'use strict';
// A small deterministic ZIP32 writer. Stored entries, fixed DOS date,
// UTF-8 names, no host paths, file attributes, extras or timestamps from disk.
const fs = require('node:fs');
const path = require('node:path');
const { crc32 } = require('node:zlib');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const plugin = 'plugins/usage-local-v1/';
const version = require('../plugins/usage-local-v1/package.json').version;
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Unexpected package version');
const filename = 'codex-token-used-panel-' + version + '.zip';
const files = [
  '.agents/plugins/marketplace.json', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'README.md',
  ...[
    '.mcp.json',
    'LICENSE',
    'mcp.json',
    'package.json',
    'plugin.json',
    '.codex-plugin/plugin.json',
    'lib/accounting.js',
    'lib/catalog.js',
    'lib/client.js',
    'lib/compatibility.js',
    'lib/diagnostic.js',
    'lib/engine.js',
    'lib/evidence.js',
    'lib/extension.js',
    'lib/hybrid.js',
    'lib/indexer.js',
    'lib/integrity.js',
    'lib/ledger32.js',
    'lib/metrics.js',
    'lib/paths.js',
    'lib/project.js',
    'lib/query.js',
    'lib/reconcile.js',
    'lib/segments.js',
    'lib/session-parser.js',
    'lib/snapshots.js',
    'lib/source.js',
    'lib/speed-index.js',
    'lib/timeline.js',
    'public/index.html',
    'public/style.css',
    'public/ui.js',
    'scripts/server.js',
    'scripts/worker.js'
  ].map(name => plugin + name)
].sort();

function source(name) {
  const file = name === 'README.md' ? 'docs/package-readme.md' : name;
  let current = root;
  for (const part of file.split('/')) {
    current = path.join(current, part);
    if (fs.lstatSync(current).isSymbolicLink()) throw Error('Linked entry');
  }
  const st = fs.statSync(current);
  if (!st.isFile() || st.nlink !== 1 || st.size > 2 ** 20) throw Error('Invalid source file');
  return fs.readFileSync(current);
}


function validate() {
  const { isBuiltin } = require('node:module');
  const allowed = new Set(files);
  function walk(dir) {
    return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(entry => {
      const name = dir + entry.name;
      if (entry.isDirectory()) return walk(name + '/');
      if (!entry.isFile() || !allowed.has(name)) throw Error('Unexpected distribution entry in ' + dir);
      return [name];
    });
  }
  const actual = [...walk(plugin), ...walk('.agents/plugins/')];
  if (files.length !== allowed.size || files.length !== actual.length + 3) throw Error('Distribution list mismatch');
  for (const name of files) {
    const text = source(name).toString('utf8');
    if (!name.endsWith('.js')) continue;
    // The runtime uses literal CommonJS imports only. Fail closed on a new loader.
    if (/\bimport\s*[(\s]|\brequire(?:\.resolve)?\s*\(\s*(?!\s*['"])/.test(text)) throw Error('Review loader in ' + name);
    for (const [, spec] of text.matchAll(/\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      if (isBuiltin(spec)) continue;
      if (!/^\.{1,2}\//.test(spec)) throw Error('External dependency in ' + name);
      const key = path.posix.join(path.posix.dirname(name), spec);
      if (!key.startsWith(plugin) || ![key, key + '.js', key + '.json'].some(f => allowed.has(f))) {
        throw Error('Missing runtime dependency in ' + name);
      }
    }
  }
  const read = name => JSON.parse(source(plugin + name));
  const pkg = read('package.json');
  const catalog = JSON.parse(source('.agents/plugins/marketplace.json'));
  if (catalog.name !== 'local-usage-v1' || catalog.plugins.length !== 1 ||
      catalog.plugins[0].name !== pkg.name || catalog.plugins[0].source.path + '/' !== './' + plugin ||
      pkg.name !== 'usage-local-v1' || !allowed.has(plugin + pkg.main)) throw Error('Marketplace mismatch');
  for (const manifest of [read('plugin.json'), read('.codex-plugin/plugin.json')]) {
    if (manifest.version !== version || manifest.name !== pkg.name) throw Error('Plugin version mismatch');
  }
  const panel = source(plugin + 'public/index.html').toString('utf8');
  if (!Number.isSafeInteger(pkg.build) || pkg.build < 1 ||
      !panel.includes('data-ui-version="' + version + '" data-ui-build="' + pkg.build + '"')) {
    throw Error('Panel version or build mismatch');
  }
  for (const name of ['.mcp.json', 'mcp.json']) {
    const servers = read(name).mcpServers;
    const server = servers[pkg.name];
    if (Object.keys(servers).length !== 1 || server?.type !== 'stdio' || server.command !== 'node' ||
        JSON.stringify(server.args) !== JSON.stringify(['--no-warnings', './' + pkg.main])) {
      throw Error('Unexpected MCP entry point');
    }
  }
}

function build() {
  validate();
  const data = [], index = [];
  let offset = 0;
  for (const name of files) {
    const bytes = source(name);
    const key = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt16LE(33, 12); // 1980-01-01
    local.writeUInt32LE(crc32(bytes), 14);
    local.writeUInt32LE(bytes.length, 18);
    local.writeUInt32LE(bytes.length, 22);
    local.writeUInt16LE(key.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(20, 4);
    local.copy(entry, 6, 4);
    entry.writeUInt32LE(offset, 42);
    data.push(local, key, bytes);
    index.push(entry, key);
    offset += local.length + key.length + bytes.length;
  }
  const central = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...data, central, end]);
}

if (require.main === module) {
  const out = path.join(root, 'dist');
  fs.mkdirSync(out, { recursive: true });
  if (!fs.lstatSync(out).isDirectory()) throw Error('Expected an ordinary dist folder');
  const bytes = build();
  const sum = createHash('sha256').update(bytes).digest('hex') + '  ' + filename + '\n';
  for (const [key, value] of [[filename, bytes], ['SHA256SUMS', sum]]) {
    const dest = path.join(out, key);
    const st = fs.lstatSync(dest, { throwIfNoEntry: false });
    if (st && (!st.isFile() || st.nlink !== 1)) throw Error('Unsafe destination');
    fs.writeFileSync(dest, value);
  }
  process.stdout.write(sum);
}
module.exports = { build, files, source, filename, version, validate };
