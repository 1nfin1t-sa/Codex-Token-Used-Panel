# Local data sources

[Accounting](token-accounting.md) · [Index architecture](architecture.md) · [Privacy](../PRIVACY.md)

These are the fields consumed by version 3.4.0. Local Codex file formats can change. The plugin makes no requests for remote history.

## Session files

Under `CODEX_HOME` or the user's default `.codex`, the [indexer](../plugins/usage-local-v1/lib/indexer.js) walks `sessions` and `archived_sessions` for supported `rollout-*.jsonl` and `rollout-*.jsonl.zst` names. Each complete line is an event. An unfinished tail waits for a newline. Missing timestamps can still contribute under All dates. Malformed and oversized records can produce diagnostics or leave a gap.

| Record | Fields and use |
|---|---|
| `session_meta` | First header supplies `id` or `thread_id`, creation time, inheritance metadata and initial `cwd`. A filename-derived alias can stand in for a missing thread. |
| `turn_context` | Turn identity and model fallback. A valid model on the usage record takes precedence. |
| `token_usage_record` | Per-request `payload.usage`, response/thread/turn identity, optional thread or cumulative usage and model. |
| `event_msg` with `token_count` | Older individual `info.last_token_usage` plus optional cumulative `info.total_token_usage`. |
| `event_msg` with `raw_response_completed` | Candidate Guardian identity, versioned envelope, parent turn, model, status, timestamps and individual `token_usage`. [Eligibility rules](usage-reconciliation.md) apply. |
| `task_started`, `task_complete` and `turn_aborted` events | Boundaries, elapsed time, TTFT and completion state. |
| `response_item` and `item_completed` | Output kind, role, identifiers, model item clocks, message content counts, tool calls, returns and execution boundaries. |
| `compacted` and `ContextCompaction` | Paired marker and explicit interval for guarded recovery. Errors, retries and unexpected order can invalidate timing. |

The [session parser](../plugins/usage-local-v1/lib/session-parser.js) recognizes the five recorded token counts and nested cache or reasoning details. It reads in chunks, avoids decoding many response bodies and limits individual records to 4 MiB on its main path. Other evidence passes have separate limits. Old counters can contribute usage without enough evidence to estimate speed.

## Local timing diagnostics

The [reader](../plugins/usage-local-v1/lib/diagnostic.js) selects the highest numeric suffix among `logs.sqlite` and `logs_N.sqlite` with one to five digits. It verifies ordinary, singly linked files and checks companions. A WAL-mode source needs existing WAL and SHM files. The connection is read-only, query-only, with trusted schema disabled. A compatible `logs` table has an integer primary key `id` plus `ts`, `ts_nanos`, `target`, `thread_id`, `process_uuid` and `feedback_log_body`.

Only selected stream and parallel-tool targets with bodies up to 8,192 bytes enter the timing projection. Matched metadata includes item opens and ends, tool receipt, execution and dispatch durations, process and turn scope. No raw body is copied into the monitor's evidence tables. A high-water mark and anchor detect reset or replacement. Batches normally scan up to 1,500 rows and overlap up to 32 earlier rows. Identical projections share a fingerprint.

A missing, busy, rotated or unsupported database may reduce [S7](generation-speed.md#s7--segmented-tool-generation) coverage. Usage and the other qualified clocks remain useful. The plugin has no independent always-on collector.

## Project association

[Project resolution](../plugins/usage-local-v1/lib/project.js) reads only the first header for the initial directory. The normalized path determines a hash and a basename label. The panel uses host-supplied thread metadata when it is valid and maps to one unique indexed project. It cannot infer a later change of directory. Manual All projects also includes unassigned threads.

## Compressed sources

The [catalog](../plugins/usage-local-v1/lib/catalog.js) pairs plain and compressed copies by logical source. The [decoder](../plugins/usage-local-v1/lib/source.js) streams Zstandard into a bounded logical view. It checks the file before and after decoding and rejects failed or partial reads. Default safeguards include a 128 MiB window limit, a decoded size ceiling of 16 GiB and an expansion bound of the larger of 128 MiB or 2,048 times compressed size. Actual storage and memory limits may be lower.

A committed prefix must still agree after conversion or relocation. Earlier verified rows can stay visible during failures. Restore access to original data, allow scanning to settle and check [diagnostics](diagnostics.md).
