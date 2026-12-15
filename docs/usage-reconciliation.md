# How one request becomes one row

[Counter formulas](token-accounting.md) · [Implementation](../plugins/usage-local-v1/lib/accounting.js) · [Warnings](diagnostics.md)

A request can appear more than once. The index retains evidence separately from the rows selected for the dashboard. It reconciles across available sources **before** applying date, project and model filters.

1. An individual `token_usage_record` is the preferred source. A response identifier or a constrained fallback identifies a request. Repeated values alone do not prove two requests are the same.
2. A legacy `token_count` can supply individual last usage. Cumulative snapshots help detect mirrors and replays. Adding snapshots would count earlier requests again.
3. Thread identity, explicit inheritance boundaries, creation times and parent relationships constrain copied history. New work in a child can count. Foreign and recognized inherited entries do not establish new usage.
4. A `raw_response_completed` event is evidence for review. Recovery requires a supported Guardian envelope, valid response identity, consistent model and counters, meaningful timestamps, a known source owner and project, and a matching active parent turn backed by primary usage. Incomplete, ambiguous or conflicting candidates cannot justify an additional request.
5. The recovered row uses the requesting project for grouping. It does not invent an executor, turn duration or speed sample. A later authoritative record with the same identity replaces the recovery. Unresolved cases may wait for more evidence.

## Example

A fictional primary request records 1,500 tokens. A separate eligible review supplies 50. A replay of that review leaves 1,550. If the primary record for the same review then arrives, the combined total remains 1,550. Filtering for the first model can show only 1,500 even when the compatibility view reports a global review. The rate uses only requests with valid clocks.

Reopening archived data can increase a total. Removing a mirror can reduce one. The panel cannot reconstruct requests missing from every trustworthy source. Treat reported usage as local evidence, independent of billing or quotas.

## Producer versions

The [accounting rules](../plugins/usage-local-v1/lib/accounting.js) recognize the Guardian envelope for session CLI versions in the 0.174 through 0.178 series. A compatible version alone is insufficient. Unexpected Guardian fields, an incomplete status, missing ownership or an unsupported producer leave completions unverified.
