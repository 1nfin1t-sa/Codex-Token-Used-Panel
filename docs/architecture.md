# Architecture

```text
Codex desktop tab
   │  MCP Apps messages
   ▼
Host ── stdio ── Node server ── on-demand worker ── read snapshots
                                      │                    ▲
                      one writer per source home           │
                                      ▼                    │
sessions + archives ──► usage and timing tables ──► monitor SQLite
optional logs ────────► projected evidence ───────► reconciliation
```

## Follow one refresh

1. The [catalog](../.agents/plugins/marketplace.json) selects the plugin root. Its [portable manifest](../plugins/usage-local-v1/plugin.json) and [MCP definition](../plugins/usage-local-v1/mcp.json) coexist with the Codex compatibility files. Both integrations start Node over stdio.
2. [server.js](../plugins/usage-local-v1/scripts/server.js) handles discovery and embeds HTML, CSS and JavaScript into one MCP Apps resource. Discovery does not open session data. The [UI](../plugins/usage-local-v1/public/ui.js) initializes with its parent and requests an app-only view. The server validates filter arguments and accepts initial thread context from host metadata.
3. [client.js](../plugins/usage-local-v1/lib/client.js) starts a worker on demand, shares identical in-flight reads and returns progress when reads take time. [engine.js](../plugins/usage-local-v1/lib/engine.js) claims an exclusive lock on a separate writer database. Other panels can read committed snapshots. The freshness marker is a timestamp, never the lock.
4. [indexer.js](../plugins/usage-local-v1/lib/indexer.js) watches the source directories and periodically reconciles file state. A logical source retains a committed byte offset, parser state and prefix evidence. The [catalog](../plugins/usage-local-v1/lib/catalog.js) coordinates one pending decode. Replacement and conversion require a matching prefix proof. Per-file savepoints prevent a rejected source from partially replacing previously indexed data.
5. [speed-index.js](../plugins/usage-local-v1/lib/speed-index.js) backfills model clocks without rewriting usage. The internal 3.1.0 value identifies a compatible cursor format. The displayed engine is 3.4.0. [ledger32.js](../plugins/usage-local-v1/lib/ledger32.js) and [reconcile.js](../plugins/usage-local-v1/lib/reconcile.js) link additional events, queue affected turns and retain verified timing evidence. A later contradiction can invalidate a result. Queries require aligned cursors and a clean queue before using supplemental timing.
6. [snapshots.js](../plugins/usage-local-v1/lib/snapshots.js) resolves project scope and performs a read transaction. Snapshot reuse depends on database generation, local day, time zone and parameters. [query.js](../plugins/usage-local-v1/lib/query.js) computes speed across filtered rows before paging history. The host returns the view to the panel via `_meta`.

The visible UI normally polls around every 1.7 seconds. The active writer normally ticks around every 1.4 seconds. The client stops an idle worker after roughly nine seconds. These intervals are scheduling targets. Large first scans, source availability and host throttling can delay updates. See [privacy and storage](../PRIVACY.md).

## Independent evidence layers

[Integrity](../plugins/usage-local-v1/lib/integrity.js) records bounded gaps and an adapter revision. [Accounting](../plugins/usage-local-v1/lib/accounting.js) combines primary rows with eligible recoveries and exclusions in a view. The writer updates these layers transactionally. An internal schema or policy revision can change independently of the plugin build.
