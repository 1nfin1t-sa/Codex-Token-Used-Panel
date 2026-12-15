# Token accounting

[Data sources](data-sources.md) · [Speed calculation](generation-speed.md) · [Dashboard](usage.md)

A conversation (thread) contains turns. One turn can trigger multiple model requests, for example before and after a tool call. Usage is summed **once per visible request**. Timing eligibility is a separate decision.

| Display | Recorded or derived value |
|---|---|
| Input | `input_tokens`, including cached input |
| Cached input | `cached_input_tokens`, falling back to `input_tokens_details.cached_tokens` |
| Uncached input | Input − cached input |
| Output | `output_tokens`, including reasoning where reported |
| Reasoning | `reasoning_output_tokens` or `output_tokens_details.reasoning_tokens` |
| Non-reasoning | Output − reasoning, potentially including tool parameters and framing |
| Total tokens | Recorded `total_tokens`. Expected to equal input + output |
| Cache hit rate | 100 × cached input / input, using sums across the filter |

Inputs must be safe integers to be retained. The parser flags missing fields, missing time, negative values, inconsistent totals and subsets larger than their parent. The UI preserves a supplied total even on disagreement. A missing counter can make that aggregate N/A because a sum is returned only if every row supplied the field. Differences require valid aggregate subsets. Zero input gives N/A for cache hit rate. An empty view displays zero total and no eligible speed.

## Synthetic example

```json
{
  "timestamp": "2032-05-12T12:00:08.050Z",
  "type": "token_usage_record",
  "payload": {
    "thread_id": "fictional-thread",
    "turn_id": "fictional-turn",
    "response_id": "fictional-request",
    "model": "demo-large",
    "usage": {
      "input_tokens": 1200,
      "cached_input_tokens": 900,
      "output_tokens": 300,
      "reasoning_output_tokens": 100,
      "total_tokens": 1500
    }
  }
}
```

The example has 300 uncached input, 200 non-reasoning output, a 75% cache hit rate and 1,500 total tokens. Adding the two subsets again would overcount by 1,000.

## Which events count?

1. Prefer individual `token_usage_record` entries. A response ID supplies a hashed request identity. With no response ID, a fallback combines thread alias, normalized usage and cumulative snapshot, or a timestamp/line fallback. A fallback key can be ambiguous.
2. Use `thread_token_usage` or `total_token_usage` to help correlate snapshots. Never sum cumulative values across requests. A `token_count` event needs an individual last usage. Counters without it are excluded.
3. Suppress delayed mirrors and matching cumulative pairs, and give ledger events precedence over older counters in the same turn. An unbound counter can also match a ledger entry by thread, time and total. Distinct request identities can carry identical token counts.
4. Ignore inherited lines up to `subagent_history_start_ordinal` and foreign thread records. For recognized children without an explicit boundary, events predating creation are ignored. Ambiguous unattributed copies can be excluded. New child activity can count independently.
5. The index keeps source rows and a distinct visible request table. If a later ledger supersedes a counter, the visible set changes. Archive moves require matching indexed content before obsolete source state is removed.

See [session-parser.js](../plugins/usage-local-v1/lib/session-parser.js), [indexer.js](../plugins/usage-local-v1/lib/indexer.js) and [query.js](../plugins/usage-local-v1/lib/query.js). Missing or changing fields can still cause gaps or ambiguity. Counts describe accessible local records. Billing, subscription quotas and other devices are outside this calculation.

## Selection and recovery

The [reconciliation layer](usage-reconciliation.md) checks Guardian candidates, identity conflicts and superseded rows globally. Filtering happens afterward. A missing field can make a derived value unavailable even when a recorded total remains useful. The compatibility view distinguishes local gaps from global conflicts. It cannot quantify records that never reached the index.
