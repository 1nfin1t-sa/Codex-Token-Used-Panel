'use strict';
// Optional developer task. Use an isolated, offline Chromium context with
// an in-memory MCP Apps host and the actual panel resource and SQLite query.
process.env.TZ = 'UTC';
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { sandbox, demo } = require('../tests/synthetic/fixture');
const { openIndex, indexer } = require('../plugins/usage-local-v1/lib/indexer');
const { query } = require('../plugins/usage-local-v1/lib/query');
const { html } = require('../plugins/usage-local-v1/scripts/server');
const out = path.resolve(__dirname, '../docs/images');
const pkg = require('../plugins/usage-local-v1/package.json');
const previewDay = Date.parse('2026-12-31T12:00:00Z');
const fixed = new Date(previewDay + 600000);
const daysAgo = n => new Date(previewDay - n * 86400000).toISOString().slice(0, 10);

async function render(workspace) {
  const box = sandbox();
  const db = openIndex(':memory:');
  const feed = indexer(db, box.home);
  let browser;
  try {
    demo(box.home, previewDay);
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
    let displayCase = null;
    await page.exposeFunction('localView', args => {
      const v = query(db, displayCase ? { ...args, model: "no-match" } : args, fixed, { listThreads: false });
      v.status.checked = +fixed;
      v.ready = true;
      v.workerBuild = v.bridgeBuild = pkg.build;
      v.bridgeVersion = pkg.version;
      v.initialProject = null;
      if (displayCase) {
        const { integrity, notices, stale, mismatch, noFiles } = displayCase;
        Object.assign(v.compatibility, { integrity, notices });
        if (stale) v.status.checked -= 15000;
        if (noFiles) v.compatibility.files = 0;
        if (mismatch) v.workerBuild = -1;
      }
      return v;
    });
    const size = (width, height) => page.setViewportSize({ width, height });
    const hostContext = { theme: 'dark' };
    if (workspace) {
      await size(1280, 800);
      await page.setContent(fs.readFileSync(path.join(__dirname, 'workspace.html'), 'utf8'));
      hostContext.styles = { variables: {
        '--color-background-primary': '#181818', '--color-text-primary': '#f5f5f5',
        '--color-text-secondary': '#aaa', '--color-border-tertiary': '#323232',
        '--font-text-sm-size': '14px', '--font-weight-medium': '600', '--border-radius-md': '8px'
      } };
    } else {
      await size(880, 620);
      await page.setContent('<style>body{margin:0}iframe{border:0;width:100%;height:100%;display:block}</style><iframe></iframe>');
    }
    await page.evaluate(({ panel, hostContext }) => {
      const frame = document.querySelector('iframe');
      window.addEventListener('message', async e => {
        if (e.source !== frame.contentWindow || !e.data.id) return;
        const { id, method, params } = e.data;
        if (params?.arguments?.recheck) window.checkedAgain = true;
        const result = method === 'ui/initialize' ? { hostContext }
          : { content: [], _meta: { view: await window.localView(params.arguments) } };
        frame.contentWindow.postMessage({ jsonrpc: '2.0', id, result }, '*');
      });
      frame.srcdoc = panel;
    }, { panel: html(), hostContext });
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
      assert.equal(await el('#warning').isVisible(), false);
      assert.ok((await el(selector).innerText()).includes(daysAgo(0)));
      if (name === 'history') {
        assert.equal(await el('#from').inputValue(), daysAgo(2));
        assert.equal(await el('#to').inputValue(), daysAgo(0));
      }
      const options = { path: path.join(out, name + '.png'), animations: 'disabled' };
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
    if (workspace) {
      await select('project', { label: 'API Playground' });
      await waitForText('#coverage', '10 of 10');
      await blur();
      await page.mouse.move(1, 1);
      await verify();
      await waitForText('#last', daysAgo(0));
      const panel = await page.locator('iframe').boundingBox();
      const last = await el('#last').boundingBox();
      assert.ok(panel.width >= 360 && panel.width <= 380 && last.y + last.height <= 800);
      const fits = await page.evaluate(() => {
        const elements = [document.documentElement, ...document.querySelectorAll('.line, .tabs, .session')];
        return elements.every(e => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight);
      });
      assert.ok(fits);
      await page.screenshot({ path: path.join(out, 'workspace.png'), animations: 'disabled' });
      console.log('workspace', panel.width, await el('#total').textContent(), await el('#speedValue').textContent());
      assert.deepEqual(errors, []);
      assert.deepEqual(network, []);
      return;
    }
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
    await el('#from').fill(daysAgo(2));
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
    // Replay controlled host views after the images. Exercise the same embedded
    // resource, warning banner, details dialog, refresh and filter handlers.
    await size(420, 940);
    const update = async (integrity, expected, notices = [], options = {}) => {
      displayCase = { integrity, notices, ...options };
      await el('#sync').click();
      await el('#total').filter({ hasText: new RegExp('^' + expected + '$') }).waitFor();
      await el('#warning').waitFor({ state: notices.length || options.stale || options.mismatch ? 'visible' : 'hidden' });
    };
    const bad = { level: 'critical', code: 'blocked', title: 'New usage format is unsupported', detail: 'Sample <svg> only' };
    const format = { level: 'warning', code: 'format', title: 'Usage format may have changed', detail: 'Sample' };
    await update('Unknown', 'N/A', [format, bad]);
    await waitForText('#headline', '[blocked]');
    assert.equal(await el('#notice').getAttribute('role'), 'alert');
    await el('#inspect').click();
    await waitForText('#otherIssues', '[format]');
    assert.ok((await el('#otherIssues').innerText()).includes('[blocked]'));
    assert.equal(await el('#otherIssues svg').count(), 0);
    await el('#close').click();
    await el('#recheck').click();
    await page.waitForFunction(() => window.checkedAgain);
    await update('No issues detected', '0');
    for (const x of ['Analyzing', 'Incomplete or uncertain', 'Reconciling', 'Waiting', 'Needs review']) {
      await update(x, 'N/A');
      await update('No issues detected', '0');
    }
    await update('No data', 'N/A', [], { noFiles: true });
    await update('No issues detected', '0');
    await update('No issues detected', 'N/A', [], { stale: true });
    await waitForText('#headline', '[stale]');
    await update('No issues detected', '0', [], { mismatch: true });
    await waitForText('#headline', '[build]');
    displayCase = null;
    await el('#sync').click();
    await el('#summary .split').waitFor();
    await verify();
    console.log('Verified visible codes, filtering, unknown coverage, zero results, retry and recovery');
    assert.deepEqual(errors, []);
    assert.deepEqual(network, []);
  } finally {
    await browser?.close();
    feed.close();
    db.close();
    box.close();
  }
}
async function main() {
  await render(true);
  if (!process.argv.includes('--workspace-only')) await render(false);
}
main().catch(e => { console.error(e); process.exitCode = 1; });
