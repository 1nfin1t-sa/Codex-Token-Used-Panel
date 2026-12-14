'use strict';
// Optional developer task. Use an isolated, offline Chromium context with
// an in-memory MCP Apps host and the actual panel resource and SQLite query.
process.env.TZ = 'UTC';
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { sandbox, demo, base } = require('../tests/synthetic/fixture');
const { openIndex, indexer } = require('../plugins/usage-local-v1/lib/indexer');
const { query } = require('../plugins/usage-local-v1/lib/query');
const { html } = require('../plugins/usage-local-v1/scripts/server');
const out = path.resolve(__dirname, '../docs/images');
const fixed = new Date(base + 600000);

// A deliberately fictional date marks the public previews. The real calendar
// stays intact for the queries, native date inputs and verification.
const endLabel = '2026-12-32';
const fixtureDay = offset => new Date(base - offset * 86400000).toISOString().slice(0, 10);
const labels = Object.fromEntries(Array.from({ length: 6 }, (_, i) =>
  [fixtureDay(i), endLabel.slice(0, 8) + (Number(endLabel.slice(8)) - i)]));

async function labelDates(panel) {
  const visible = await panel.evaluate((root, days) => {
    const doc = root.ownerDocument;
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const updated = node.data.replace(/\b\d{4}-\d{2}-\d{2}\b/g, date => days[date] ?? date);
      if (updated !== node.data) node.data = updated;
    }
    for (const input of root.querySelectorAll('#dates input')) {
      input.dataset.preview = days[input.value];
    }
    return root.innerText;
  }, labels);
  assert.ok(visible.includes(endLabel));
  assert.ok(!visible.includes(fixtureDay(0).slice(0, 4) + '-'));
}

async function render() {
  const box = sandbox();
  const db = openIndex(':memory:');
  const feed = indexer(db, box.home);
  let browser;
  try {
    demo(box.home);
    for (let i = 0; i < 5; i++) {
      assert.equal(feed.tick(true).errors, 0);
      if (!query(db, {}, fixed).speed.analyzing) break;
    }
    assert.equal(query(db, { range: 'all' }, fixed).speed.filtered.n, 30);
    fs.mkdirSync(out, { recursive: true });
    browser = await chromium.launch({ headless: true, executablePath: process.env.PREVIEW_BROWSER });
    const ctx = await browser.newContext({ offline: true, deviceScaleFactor: 2,
      colorScheme: 'dark', timezoneId: 'UTC', locale: 'en-US', reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    const network = [], errors = [];
    page.on('request', r => { if (/^https?:/.test(r.url())) network.push(r.method()); });
    page.on('pageerror', err => errors.push(err.message));
    await page.clock.setFixedTime(fixed);
    await page.exposeFunction('localView', args => {
      const v = query(db, args, fixed, { listThreads: false });
      v.status.checked = +fixed;
      v.ready = true;
      v.initialProject = null;
      return v;
    });
    const size = (width, height) => page.setViewportSize({ width, height });
    await size(880, 620);
    await page.setContent('<style>body{margin:0}iframe{border:0;width:100%;height:100%;display:block}</style><iframe></iframe>');
    await page.evaluate(panel => {
      const frame = document.querySelector('iframe');
      window.addEventListener('message', async e => {
        if (e.source !== frame.contentWindow || !e.data.id) return;
        const { id, method, params } = e.data;
        const result = method === 'ui/initialize' ? { hostContext: { theme: 'dark' } }
          : { content: [], _meta: { view: await window.localView(params.arguments) } };
        frame.contentWindow.postMessage({ jsonrpc: '2.0', id, result }, '*');
      });
      frame.srcdoc = panel;
    }, html());
    const frame = page.frameLocator('iframe');
    const el = selector => frame.locator(selector);
    const select = async (key, value) => {
      await el('#' + key).selectOption(value);
      await el('#body').waitFor({ state: 'visible' });
    };
    const waitForText = (selector, s) => el(selector).filter({ hasText: s }).waitFor({ state: 'attached' });
    const blur = () => el('body').evaluate(b => b.ownerDocument.activeElement?.blur());
    async function verify() {
      const state = await el('body').evaluate(b => {
        const doc = b.ownerDocument;
        const get = id => doc.getElementById(id);
        const text = id => get(id).textContent;
        const mode = get('speedMode').value;
        const args = Object.fromEntries(['range', 'from', 'to', 'project', 'model', 'calculation']
          .map(k => [k, get(k).value]));
        return { mode, args, total: text('total'), rate: text('hit'), speed: text('speedValue'),
          bars: [...doc.querySelectorAll('#summary .portion')].map(x => Number(x.getAttribute('width'))),
          fit: doc.documentElement.scrollWidth <= doc.defaultView.innerWidth };
      });
      assert.equal(state.fit, true);
      const { summary: s, speed } = query(db, state.args, fixed);
      assert.equal(state.total, s.total_tokens.toLocaleString('en-US'));
      assert.equal(s.total_tokens, s.input_tokens + s.output_tokens);
      assert.equal(s.uncached, s.input_tokens - s.cached_input_tokens);
      assert.equal(s.nonreason, s.output_tokens - s.reasoning_output_tokens);
      assert.ok(s.uncached >= 0 && s.nonreason >= 0);
      assert.equal(state.rate, (s.cached_input_tokens / s.input_tokens * 100).toFixed(1) + '%');
      assert.deepEqual(state.bars, [s.rate * 100, s.reasoning_output_tokens / s.output_tokens * 100]);
      const b = speed[state.mode];
      assert.equal(state.speed, (b.tokens / (b.ms / 1000)).toFixed(1));
      const coverage = await el('#coverage').textContent();
      for (const ratio of [speed.filtered.n / speed.n, speed.filtered.tokens / speed.totalOutput]) {
        assert.ok(coverage.includes((100 * ratio).toFixed(2) + '%'));
      }
    }
    async function shot(name, selector = 'main') {
      await blur();
      await page.mouse.move(1, 1);
      await verify();
      await labelDates(el(selector));
      const options = { path: path.join(out, name + '.png'), animations: 'disabled' };
      if (name === 'history') {
        assert.equal(await el('#from').getAttribute('data-preview'), labels[fixtureDay(2)]);
        assert.equal(await el('#to').getAttribute('data-preview'), endLabel);
        options.style = '#dates input::before { content: attr(data-preview); position: absolute; } ' +
          '#dates input::-webkit-datetime-edit { visibility: hidden; }';
      }
      if (selector === 'dialog') {
        const { x, y, width } = await el('dialog').boundingBox();
        const last = await el('#turnSpeed').boundingBox();
        await page.screenshot({ ...options, clip: { x, y: Math.ceil(y), width,
          height: Math.floor(last.y + last.height + 11 - Math.ceil(y)) } });
      } else await el(selector).screenshot(options);
      console.log(name, await el('#total').textContent(), await el('#speedValue').textContent());
    }
    await el('#summary .split').waitFor();
    await select('range', 'week');
    await waitForText('#coverage', '30 of 30');
    await shot('dashboard-dark');
    await select('speedMode', 'ten');
    await verify();
    await select('speedMode', 'filtered');
    await el('#about').click();
    await size(640, 1040);
    await shot('hybrid', 'dialog');
    await select('calculation', 'legacy');
    await waitForText('#engineNote', 'Legacy S3');
    await shot('legacy', 'dialog');
    await select('calculation', 'hybrid');
    await waitForText('#engineNote', 'Hybrid');
    await select('theme', 'light');
    await el('#close').click();
    await size(880, 620);
    await shot('dashboard-light');
    await size(760, 1380);
    await select('project', { label: 'API Playground' });
    await select('model', 'demo-large');
    await select('range', 'custom');
    await el('#from').fill(fixtureDay(2));
    await waitForText('#coverage', '2 of 2');
    await el('#history > summary').click();
    await el('#list .row').first().click();
    await el('.detail details').first().waitFor();
    await shot('history');
    await el('#history > summary').click();
    await el('#about').click();
    await select('theme', 'dark');
    await el('#close').click();
    await select('range', 'week');
    await waitForText('#coverage', '5 of 5');
    await select('speedMode', 'ten');
    for (const width of [880, 681, 680, 601, 600, 390, 355, 320]) {
      await size(width, 940);
      await verify();
      if (width === 390) await shot('compact');
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(network, []);
  } finally {
    await browser?.close();
    feed.close();
    db.close();
    box.close();
  }
}
render().catch(e => { console.error(e); process.exitCode = 1; });
