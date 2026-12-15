# Compatibility and incomplete data

[Source formats](data-sources.md) · [Diagnostic codes](diagnostics.md) · [Upgrading](upgrading.md)

The panel works from evidence already written on this computer. Codex can change event names, field types, inheritance boundaries, file encodings, the local log schema or host APIs. A version number alone cannot prove compatibility.

## Reading an empty result

| Observation | Interpretation |
|---|---|
| A healthy, populated index has no matches | The selected filters return 0. Try All dates, All models and All projects. |
| An explicit zero on a recognized request | Zero is a possible recorded value. A ratio with a zero denominator is unavailable. |
| No known files, an uncertain empty selection, pending reconciliation or a stale index | N/A until there is enough evidence. During initial connection the summary can be hidden. |
| A nonempty selection has an integrity warning | Read the warning, scope and last check time. Confirmed values may remain while other evidence is missing. |
| Usage is present and speed is N/A | Check timing evidence and sample coverage separately. |

Changing filters hides the old summary until the matching response arrives. Out-of-order responses from the previous selection are ignored. **Settings and help** distinguishes source, usage format, timing, index, recovery, build and global reconciliation status. Unknown host versions stay unknown. An integrity warning outside the filters does not establish missing tokens inside them.

## Detection limits

The reader checks recognizable usage shapes, counter relationships, version fields and source continuity. Repeated rejected records can raise an unsupported-format warning. Three distinct completed activities without matching usage in one file and model can raise a warning after a 90-second grace period. The signal is bounded. A completed turn does not imply a fixed number of requests. A quiet panel, a new unrecognized event or a short session can escape detection.

Wait for pending work, restore read access and use **Check again** if available. Protect the original session files. A maintained reader, parser, format adapter or reconciliation rule can revisit retained evidence when there is enough information. A new release cannot promise recovery of deleted data, absent counters or missing clocks. Never edit a session to force a match.

Maintainers should build a fictional fixture, verify ownership and units, test missing fields and duplicate sources, bump the relevant internal revision when needed, and test both fresh and incremental indexing. Keep the prior compatible result until replacement evidence passes validation.

## Scope and diagnostics

The panel shows recognized gaps, waiting activity, the last verified event and global accounting status. These checks measure the available evidence. A clean result cannot prove that every request reached the local files.
