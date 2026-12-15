# Privacy by design

**The plugin processes usage locally.** It has no external analytics server, telemetry client, account, OAuth flow, API key requirement, model request, HTTP listener or login service. Codex still handles its own accounts, model connections, permissions and data. Fetching updates from GitHub uses the network independently of panel analytics.

## What the plugin can read

The Node process runs with your local permissions. [Source discovery](plugins/usage-local-v1/lib/indexer.js) reads matching rollout files from `sessions` and `archived_sessions` under the effective `CODEX_HOME` (normally `~/.codex`). Those files can contain private text. The parser reads bytes, skips known payloads where possible and can decode other JSON objects in memory. It needs session headers, usage counters, model labels, identifier fields and event boundaries. The initial working directory is used as a label and grouping key. The plugin does not scan the contents of that project.

[Diagnostic timing](plugins/usage-local-v1/lib/diagnostic.js) can open the highest supported numbered local logs SQLite source, or the unnumbered file, read-only. It checks the schema, reads selected metadata and examines bounded diagnostic bodies for stream and execution timing. It can see an existing WAL. It skips unsupported or inaccessible sources. Raw bodies may exist transiently in memory. This code does not require a user to turn on more logging or change a Codex database.

## What remains on disk

| Data | Purpose |
|---|---|
| Token counts, models, dates, timestamps, issues, request and turn timing | Aggregation, filtering and diagnostics |
| Initial directory **basename** and shortened directory hash | Project selection, including folders with matching names |
| Thread and turn aliases, hashed response, item, call, context and process keys | Joins, attribution and duplicate suppression |
| File fingerprints, cursor state, source generation, row positions and status | Incremental scans, replacement and rotation handling |
| Sanitized item facts, timing proofs, wait and execution durations | Rechecking estimates after the original logs rotate |
| Worker lock database, SQLite companions and a check-time marker | Coordination and freshness across panels |

The index schema has no message-body, prompt, reasoning-text, tool-argument, tool-result or raw log-body column. A reasoning token count is a number. The normal parser stores a project label instead of the full working directory. Labels and model names are still user-controlled metadata. An identifier-shaped or sensitive folder name can be visible in full.

**Pseudonyms are linkable.** UUID-shaped thread and turn aliases keep eight characters at either end and add a short hash. Other keys can be deterministic, truncated or derived from predictable inputs. Hashing is neither encryption nor a guarantee of anonymity. The database is not encrypted by this plugin. Protect it with OS permissions, disk protection and appropriate backup and sync settings.

The panel stores appearance, date preset and speed calculation in local browser storage when available. It does not persist the selected project, thread, usage history or speed mode there. Removing the SQLite index does not clear host-managed UI preferences.

## What reaches the host

The [stdio server](plugins/usage-local-v1/scripts/server.js) exposes app-only tools. The UI requests a view through the parent MCP Apps bridge. Counts, labels, timing details and abbreviated identifiers may travel through that local host interface. Views are in the tool result's `_meta` with an empty content list. The UI can report a short layout status to the bridge. It takes no screenshots. No external resources are needed for the shipped panel.

The plugin cannot control other software with local access, the host's own logging, cloud backup, screen sharing or content that you copy into a chat or issue. Do not publish a working index, screenshots of actual usage, raw logs or diagnostic output.

## Retention

Usage, cursors and matching timing evidence may persist across restarts. An unavailable source can leave indexed records visible. Deleting or moving a source file is not a reliable way to clear the index. Unpinned diagnostic facts are pruned on collection after 14 days or beyond 30,000 entries. Pinned facts supporting a selection or recording contradictory evidence can remain long term. This limit does not apply to the entire index. When the panel is inactive, unobserved evidence can rotate away. Rebuilding may lose those estimates.

## Storage and removal

[paths.js](plugins/usage-local-v1/lib/paths.js) chooses the following default folders.

| OS | Monitor data for the default home |
|---|---|
| Windows | `%LOCALAPPDATA%\CodexUsageMonitor\data` |
| macOS | `~/Library/Application Support/CodexUsageMonitor/data` |

Custom Codex homes normally use `CodexUsageMonitor/sources/<home-hash>/data` under the same parent. The hash comes from the resolved home path (case-folded on Windows). If you cannot identify the correct source, leave it in place. The index is `index.sqlite` alongside `writer.sqlite` and their auxiliary files.

1. Close every usage panel. The worker starts on demand and normally stops after about nine idle seconds. Disable or [uninstall](docs/installation.md#disable-or-remove) the plugin to prevent reopening.
2. Quit clients using the index. Keep the data folder to preserve history, or remove **only** the matching monitor `data` folder, including its SQLite sidecars, while all clients are stopped. You can keep your extracted marketplace elsewhere.
3. Preserve the rest of the monitor directory, `CODEX_HOME`, original sessions, archives, chats and official diagnostic files. Reopening an enabled panel can create a new index from available sources.

For responsible reporting, see [SECURITY.md](SECURITY.md).

## Compressed data and diagnostic state

Decoding can expose original session bytes in memory. Larger logical files can spill to authenticated encrypted blocks in temporary monitor storage using a fresh in-memory key. The writer cleans up its temporary blocks. A crash can leave encrypted files for a later cleanup. The normal SQLite index remains unencrypted.

The index can also keep version information, validation issues, reconciliation reasons, hashed identities and timing evidence. Treat these as sensitive metadata. Use only invented examples in public reports. See [source limits](docs/data-sources.md#compressed-sources) and [security reporting](SECURITY.md).
