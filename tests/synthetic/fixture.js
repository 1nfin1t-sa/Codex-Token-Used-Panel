'use strict';
// Invented identifiers, clocks and counters only.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { DatabaseSync } = require('node:sqlite');
const base = Date.parse('2032-05-12T12:00:00Z');
const marker = 'fictional-private-body';
const thread = ['12345678', '0000', '4000', '8000', '000000000001'].join('-');

function sandbox() {
  // Windows runners may abbreviate a profile component in TEMP. Pass the
  // canonical path to the worker so a short name cannot mimic a linked home.
  const parent = fs.realpathSync.native(os.tmpdir());
  const root = fs.mkdtempSync(path.join(parent, 'usage 測試 '));
  const home = path.join(root, '.codex');
  const local = path.join(root, 'AppData', 'Local');
  for (const d of ['sessions', 'archived_sessions']) fs.mkdirSync(path.join(home, d), { recursive: true });
  fs.mkdirSync(local, { recursive: true });
  const env = { HOME: root, USERPROFILE: root, LOCALAPPDATA: local, CODEX_HOME: home,
    TMP: root, TEMP: root, TMPDIR: root, TZ: 'UTC' };
  for (const key of ['SystemRoot', 'WINDIR', 'PATH']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return { root, home, local, env, close() {
    if (fs.realpathSync(root) !== path.join(fs.realpathSync(path.dirname(root)), path.basename(root))) {
      throw Error('Temporary directory changed');
    }
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  } };
}

function usage(input, cached, output, reasoning) {
  return { input_tokens: input, cached_input_tokens: cached, output_tokens: output,
    reasoning_output_tokens: reasoning, total_tokens: input + output };
}
const row = (at, type, payload) => ({ timestamp: new Date(at).toISOString(), type, payload });
const header = (id = thread, project = 'Example Project', at = base - 864000000) =>
  row(at, 'session_meta', { id, cwd: '/examples/' + project });
const lines = rows => rows.map(x => JSON.stringify(x) + '\n').join('');
function write(home, name, rows, archived = false) {
  const file = path.join(home, archived ? 'archived_sessions' : 'sessions', 'rollout-' + name + '.jsonl');
  fs.writeFileSync(file, lines(rows));
  return file;
}

// The first item starts at TTFT. Subsequent requests follow the previous usage event.
function turn({ id = thread, name = 'example', at = base, wait = 2000, model = 'demo-large',
  counts = [[1200, 900, 300, 100, 6000]], compact = false, finish = true } = {}) {
  const scope = { thread_id: id, turn_id: name };
  const event = (ms, type, info = {}) => row(at + ms, 'event_msg', { type, ...scope, ...info });
  const rows = [event(0, 'task_started')];
  let cursor = wait ?? 1000;
  for (const [i, [input, cached, output, reasoning, duration]] of counts.entries()) {
    const item = (kind, begin, stop, tokens) => {
      const message = kind === 'AgentMessage';
      const key = name + '-' + kind + '-' + i;
      rows.push(row(at + stop, 'response_item', {
        type: message ? 'message' : 'reasoning', id: key, role: 'assistant', content: marker
      }));
      rows.push(event(stop, 'item_completed', { item: { type: kind, id: key, text: marker },
        started_at_ms: at + begin, completed_at_ms: at + stop, content_token_count: tokens }));
    };
    if (compact && i === 1) {
      rows.push(row(at + cursor + 500, 'compacted', {}));
      rows.push(event(cursor + 1000, 'item_completed', {
        item: { type: 'ContextCompaction', id: name + '-boundary' },
        started_at_ms: at + cursor, completed_at_ms: at + cursor + 1000 }));
      cursor += 1500;
    }
    const mid = cursor + (reasoning ? Math.floor(duration / 3) : 0);
    if (reasoning) item('Reasoning', cursor, mid);
    if (output > reasoning) item('AgentMessage', mid, cursor + duration, output - reasoning);
    cursor += duration + 50;
    rows.push(row(at + cursor, 'token_usage_record', { ...scope, response_id: name + '-' + i,
      model, usage: usage(input, cached, output, reasoning) }));
    cursor += 500;
  }
  if (finish) rows.push(event(cursor, 'task_complete',
    { duration_ms: cursor, time_to_first_token_ms: wait }));
  return rows;
}

// Reasoning [1,2.5) and generation [3,5.5) seconds. The handler runs later.
function segmented(kind = 'custom_tool_call') {
  const ids = { thread_id: 'synthetic-thread', turn_id: 'demo-segment' };
  const event = (ms, type, fields = {}) => row(base + ms, 'event_msg', { type, ...ids, ...fields });
  const rows = [
    header(ids.thread_id), event(0, 'task_started'),
    row(base + 2500, 'response_item', { type: 'reasoning', id: 'reason', content: marker }),
    event(2500, 'item_completed', { item: { type: 'Reasoning', id: 'reason' },
      started_at_ms: base + 1000, completed_at_ms: base + 2500 }),
    row(base + 5500, 'response_item', { type: kind, id: 'tool', call_id: 'demo-call', arguments: marker }),
    row(base + 5550, 'token_usage_record', { ...ids, response_id: 'demo-response',
      usage: usage(900, 450, 160, 60), model: 'demo-large' }),
    row(base + 11520, 'response_item', { type: kind + '_output', call_id: 'demo-call', output: marker }),
    event(12000, 'task_complete', { duration_ms: 12000 })
  ];
  const done = 'handle_output_item_done codex.response.receive_wait_ms=12.5 ';
  const tool = done + 'otel.name="' + kind + '" ';
  const facts = [
    [1000, 'Output item item_type=reasoning item_id=reason'],
    [2500, done + 'Output item item_type=reasoning item_id=reason'],
    [3000, 'Output item item_type=' + kind + ' item_id=tool'],
    [5500, tool + 'ToolCall: ' + marker],
    [11512, tool + 'tool call completed event.name="codex.tool_call" tool_source=direct ' +
      'execution_started=true dispatch_duration_ms=10 handler_duration_ms=6000 ' +
      'total_duration_ms=6010 call_id=demo-call', true]
  ];
  function logs(home, suffix = '', data = facts) {
    const db = new DatabaseSync(path.join(home, 'logs' + suffix + '.sqlite'));
    try {
      db.exec('CREATE TABLE logs(id INTEGER PRIMARY KEY,ts INTEGER,ts_nanos INTEGER,' +
        'target TEXT,thread_id TEXT,process_uuid TEXT,feedback_log_body TEXT)');
      const add = db.prepare('INSERT INTO logs VALUES(NULL,?,?,?,?,?,?)');
      for (const [at, body, run] of data) {
        add.run(Math.floor((base + at) / 1000), (base + at) % 1000 * 1e6,
          run ? 'codex_core::tools::parallel' : 'codex_core::stream_events_utils',
          ids.thread_id, 'demo-process', 'thread_id=' + ids.thread_id + ' turn_id=' + ids.turn_id + ' ' + body);
      }
    } finally { db.close(); }
  }
  return { rows, facts, logs };
}

function demo(home, endDay = base) {
  const projects = ['Example Project', 'API Playground', 'Documentation'];
  for (const [p, project] of projects.entries()) {
    const id = 'example-project-' + p;
    const data = [header(id, project, endDay - 10 * 86400000)];
    for (let i = 0; i < 6; i++) {
      const r = 6 * p + i;
      const counts = [
        [5000 + 340 * r, 3200 + 260 * r, 420 + 16 * r, 154 + 7 * r, 7800 + 100 * r],
        [7200 + 280 * r, 5400 + 220 * r, 280 + 12 * r, 120 + 4 * r, 5000 + 80 * r]
      ];
      if (i % 3 === 0) counts.pop();
      data.push(...turn({ id, name: 'example-' + r, at: endDay - i * 86400000 - p * 1800000,
        wait: i === 3 ? null : 1400 + r * 20, model: (i + p) % 2 ? 'demo-mini' : 'demo-large', counts }));
    }
    write(home, 'project-' + p, data, p === 2);
  }
}
module.exports = { sandbox, base, thread, marker, row, header, usage, lines, write, turn, segmented, demo };
