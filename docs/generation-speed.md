# Estimated generation speed · engine 3.4.0

[Dashboard guide](usage.md) · [Compare the calculations](#hybrid-vs-legacy-s3) · [Speed modes](#speed-modes) · [Timing sources](data-sources.md)

**How much output did the model produce during the intervals we can attribute to it?** The panel reports eligible output tokens divided by eligible generation seconds. It measures completed observations from local files. A server decode clock is unavailable.

A turn can contain many requests. Total output for one request already includes reasoning and can include tool arguments. Text appearing on screen can therefore advance at a different rate. Scheduling, buffering, local processing and the point at which the first token is reported can all shift the measured boundaries. A short window magnifies those effects.

## Hybrid vs Legacy S3

Choose **Settings and help → Generation speed calculation**. Start with Hybrid for ordinary work. Select Legacy S3 for comparisons with earlier first-request measurements or to inspect what the extra samples change. Changing this setting leaves token accounting intact.

| Question | Hybrid (Recommended) | Legacy S3 |
|---|---|---|
| How is time selected? | First qualifying source per request | Turn start plus time to first token (TTFT), through first output endpoint |
| First request | Keeps a qualifying S3 exactly | Eligible with reliable boundaries |
| Later requests | Can use complete item clocks | Turn TTFT applies only once |
| Reasoning | May have explicit intervals | Depends on TTFT and the endpoint |
| Tool generation | A qualifying S3 or supported S7 | Can end at a first tool call |
| Tool execution | Rejects overlapping or ambiguous evidence | Rejects detectable overlap |
| Context compaction | Can recover isolated windows | Original first-request checks |
| Sample selection | Often covers more steps in a long task | Favors turns with complete first-request evidence |
| Recomputing | May require matching several sources | Simpler to reproduce |
| Server decoding | Local estimate | Local estimate |

**Selection order** in [hybrid.js](../plugins/usage-local-v1/lib/hybrid.js), [segments.js](../plugins/usage-local-v1/lib/segments.js) and [query.js](../plugins/usage-local-v1/lib/query.js)

```text
One ledger request
  ├─ qualifying first-request TTFT clock  → S3
  ├─ complete model item intervals        → S6
  ├─ verified compaction boundaries       → Recovered S6
  ├─ verified single custom tool stream   → S7 on Windows
  └─ incomplete or conflicting evidence   → Pending or N/A
```

Stop at the first match. There is one numerator and one duration per selected request. No speed comparison, averaging across methods or prediction is involved. During the initial item-clock pass the panel can temporarily show Legacy S3. The later evidence pass can add samples in batches.

### Which is more accurate?

Separate **confidence in a boundary** from **how much of the workload it represents**. S3 is easy to inspect when the initial wait and output endpoint belong to one request. An observed first token may already follow some reasoning. Item clocks can isolate gaps and later messages, but still reflect local event handling. Two consistent clocks can share the same delay. Neither method establishes a fixed accuracy percentage.

For identical eligible S3 requests the rates agree. Differences in filtered results often reflect which requests qualify. Long reasoning, tool-heavy work and follow-up messages may have different rates. More samples can improve representation while leaving individual measurements uncertain. Compare the same filters, coverage and item mix before drawing conclusions.

### Synthetic example · two averages from one turn

| Request | Output | Evidence | Seconds | Rate |
|---|---:|---|---:|---:|
| A | 300 | First request, S3 | 6 | 50 t/s |
| B | 160 | Later request, Windows S7 | 4 | 40 t/s |
| C | 40 | Timing missing | — | — |

| Calculation | Weighted result | Request coverage | Output coverage |
|---|---:|---:|---:|
| Legacy S3 | 300 / 6 = **50 t/s** | 1 / 3 = 33.33% | 300 / 500 = 60% |
| Hybrid | 460 / 10 = **46 t/s** | 2 / 3 = 66.67% | 460 / 500 = 92% |

Both count all 500 output tokens for usage. Hybrid includes the slower follow-up, so its estimate is lower. The faster number alone tells us nothing about accuracy. C prevents a full-turn estimate. The [synthetic suite](../tests/synthetic/usage.test.js) exercises weighted totals and the individual timing rules separately.

## Legacy S3

[metrics.js](../plugins/usage-local-v1/lib/metrics.js) identifies the first ledger request **before** filters, using its original file and turn order. Turn TTFT measures one wait at the beginning. After a tool result there is no second turn-start timestamp or independently attributable turn TTFT. Reusing that wait would change the meaning of the estimate.

| Symbol | Meaning | Unit |
|---|---|---|
| N | Request output including reasoning | tokens |
| T0 | Timestamp of the task start | ms |
| W | Turn completion's `time_to_first_token_ms` | ms |
| E | Verified first-request output endpoint | ms |

```text
generation_ms = E − T0 − W
speed_tps     = N × 1000 / generation_ms
```

The endpoint may be an assistant response event, the end of a matching AgentMessage, or a model tool call. Reasoning alone cannot close this window. A tool result is never the endpoint.

- Require a completed turn, positive elapsed time and a wall duration within 50 ms of `duration_ms`. When integer-second start or completion fields are available, each must agree within strictly less than 1,050 ms.
- Require a matched first request with thread, turn and response identity, more than one output token, valid timing and no unsafe boundary. A contradictory first-turn cumulative output count, repeated start, retry, stream failure, conflicting ordering or unsafe tool boundary can disqualify it.
- W is a nonnegative integer below elapsed time. Usage must follow T0 + W and be no later than turn completion. An early output more than 20 ms before T0 + W fails the check.
- E must fall inside the window and no more than 1,000 ms before usage. For multiple requests, an isolated assistant or tool-call endpoint is required. Reject execution at or before the usage boundary when detected, invalid item ordering and durations **at or below 200 ms**.

**Synthetic example.** T0 = 0 s, W = 2 s, E = 8 s. With 300 output tokens, the duration is 6 s and the result is **50 t/s**.

## S6 · model item timing

A matched ledger request supplies the numerator. The denominator comes from complete `Reasoning` and `AgentMessage` clocks on completed items. Let R and A be their respective half-open intervals.

```text
duration_ms = length(union(R ∪ A))
speed_tps   = N × 1000 / duration_ms
```

The clocks already describe generation, so there is no further TTFT deduction. Touching or overlapping intervals merge. A gap between disjoint intervals contributes zero. **Synthetic example.** Intervals [1, 3), [2, 4) and [5, 6) seconds cover 4 seconds in total.

[Evidence](../plugins/usage-local-v1/lib/evidence.js) and the [speed index](../plugins/usage-local-v1/lib/speed-index.js) check event order, identity and agreement between the clock and evidence tables. The lower bound is the turn start or previous request's usage time. Intervals must be positive and fit before the assigned usage event. Different clocks for one item, ambiguous retries, missing required intervals, overlapping execution, a result inside the generation span or an unmeasured tool call can invalidate the sample.

Reasoning presence must agree with the usage counter. Each message needs a positive content count. With M messages, the residual `N − reasoning − sum(message content tokens)` must be between 0 and 11 × M inclusive. This allowance handles framing. It adds no tokens. A reasoning-only sample must account for all output. The last endpoint must precede usage by at most 1,000 ms. Union duration must exceed 200 ms. Accepted intervals of 500 ms or less receive a short-interval flag.

## Recovered S6 · context compaction

A compaction marker makes ordinary assignment ambiguous. [timeline.js](../plugins/usage-local-v1/lib/timeline.js) pairs ordered `compacted` markers with distinct completed `ContextCompaction` items and corresponding execution facts. Marker time must lie inside the compaction interval. Completion must follow the marker in file order, be within 1,000 ms of the interval end and agree with the turn bounds. Missing pairs, crossing order or overlaps block recovery.

```text
Synthetic example · seconds
  [1──3)  usage A     [4───6)         [7──10)  usage B
    S6                compaction         S6
 credited              excluded        credited
```

The engine removes only the verified ambiguity markers for the second S6 check. It blocks usage inside compaction and windows crossing that boundary. Model IDs, order, request ownership and any previous tool return still have to agree. It can recover eligible windows on either side without joining them across compaction. The usage ledger is unchanged.

## S7 · segmented tool generation

Only a **single, fully paired Windows `custom_tool_call` per request** can use S7. A `function_call`, multiple calls, missing receipt or another platform cannot qualify. Earlier eligible S3 and S6 results stand. The rest remain excluded until sufficient evidence exists.

| Observation | What it establishes |
|---|---|
| Reasoning and optional assistant message start/end | Eligible R and A from session items, checked against diagnostic open/end clocks |
| Tool item first observed | Start of G, tied to the response item ID |
| Completed tool call received | End of G, cross-checked against the session call time |
| Dispatch | Scheduling after receipt, checked using duration fields |
| Handler execution | Direct execution evidence and elapsed time, excluded |
| Tool result returned | Matching call ID and a boundary before the next usage record |

```text
Synthetic example · one request, times in seconds
1.0           2.5   3.0               5.5                  11.52
| reasoning    | gap | tool generation | dispatch + handler    | result
[   include   )      [     include    )    exclude
             ↑ no generation clock covers the gap
```

```text
R = verified reasoning intervals
A = verified assistant message intervals
G = verified tool generation interval
duration_ns = length(union(R ∪ A ∪ G))
speed_tps   = N × 1,000,000,000 / duration_ns
```

Here 1.5 s of reasoning plus 2.5 s of tool generation totals 4 s. For 160 output tokens, **160 / 4 = 40 t/s**. The half-second gap, scheduling and six-second handler contribute no time. Reasoning is included once. No TTFT is subtracted. See [segmented()](../tests/synthetic/fixture.js) for the paired synthetic events.

### How S7 verifies a match

1. [Session links](../plugins/usage-local-v1/lib/timeline.js) align the ordered response, item, call, usage and result with one file, thread and turn. A valid completed clock, unique identities, increasing request times, complete model clocks, a clean boundary and a matching result after usage and before the next usage record are required. The prior tool must have returned before this generation starts.
2. [Diagnostic projection](../plugins/usage-local-v1/lib/diagnostic.js) reads supported local log fields. The tool open and direct run must match by item and call keys. Exactly one receipt and one run must match the same source generation, process and positive `codex.response.receive_wait_ms` value in this context. That value helps pair events. It cannot isolate network latency.
3. [Pairing](../plugins/usage-local-v1/lib/segments.js) requires unique model open/end pairs, consistent types and clocks, no intervening stream item or overlapping execution, and ordered tool open, receipt, run completion and result. The session call must be within 1,000 ms before usage. The direct handler must have run without an abort, have positive duration, and total time must agree with dispatch plus handler within 0–1 ms. The conservative execution start bound must follow receipt.
4. Recorded non-reasoning output must exceed message content plus the full framing allowance. Tool parameters can consume output. The engine never infers their token count from characters. At least one preceding model item is required.
5. The tool interval must be at least 200 ms and combined generation strictly over 200 ms. Compared boundaries must agree within 2 ms, and the primary and alternative interval totals must agree within 1% by ratio. These thresholds reject conflicting local observations. They are **not** accuracy guarantees.

Using the entire turn and subtracting handler duration would still count queues, gaps and unrelated work. Only verified intervals contribute. Diagnostic facts can rotate before the plugin sees them. See [retention](../PRIVACY.md).

## Speed modes

The calculation assigns a duration. The mode chooses the sample set, newest first, within the date, model and project filters.

| Mode | Selection |
|---|---|
| Latest request | Most recent eligible request. A timestamp and skipped count explain why an older sample can remain visible. |
| Last 10 requests | Up to ten eligible requests, skipping unavailable or pending rows along the way. |
| Filtered average | Every eligible request, independent of history expansion, grouping and pagination. |

Both aggregates divide **sum of output by sum of generation seconds**. A plain mean would give a short burst as much influence as a long response. Concurrent requests each contribute their own duration. Overlaps merge only inside a request.

**Settings and help** reports request coverage (eligible / all filtered requests) and output coverage (eligible output / all filtered output) across the whole filter. Unknown or zero denominators can yield N/A. The method breakdown shows the Hybrid choices even when comparing Legacy S3. Skipped samples still contribute to usage. **Pending** means the panel is waiting for evidence. **N/A** means no eligible timing is available. **Estimated** identifies a local measurement. Usage can rise before a turn closes or after timing has been lost.

**Completed turns** is a separate Hybrid diagnostic. It requires a completed, fully selected turn with a single matching clock record, all requests timed, consistent counts and ordered, non-overlapping windows. The additional recovery path also checks for a single model. Its rate divides total output by summed generation time. A partial turn cannot contribute a full-turn rate. It never adds another request sample.

**Other diagnostics** include turn TTFT once per matching turn with a unique valid wait, the latest timed assistant item's content rate and request throughput. The latter can include initial waiting from task start, user event or a tool result through usage (last output for legacy counters), capped at ten minutes per window. These have different numerators or boundaries from generation speed.

## Timing after recovery

Reindexing a compressed session can restore a clock when all required events survive. A recovered Guardian total supplies no independent timing. Compare eligible requests and output coverage before comparing estimates. Check the timing source status in Settings and help.
