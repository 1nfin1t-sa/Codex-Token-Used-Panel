# Changelog

Versions are ordered by semantic version. Dates record original completion. The historical snapshots were published later. The 2.x and early 3.x sources predate the first public commit. Their snapshot history ends at 3.1.0. The existing public history starts at 3.2.0.

[Latest installation](docs/installation.md) · [Upgrade guide](docs/upgrading.md) · [Release process](docs/release-process.md)

## 3.4.0 · Reconcile Guardian requests across usage sources

Original Build 1 completed 2026-12-14 · Public Build 2 prepared 2026-12-15 · [Release](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/tag/v3.4.0) · [Source](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/tree/v3.4.0) · [Compare with 3.3.0](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/compare/v3.3.0...v3.4.0)

Local Token Usage shows per-request counters and estimated generation speed in a Codex side panel. Some automatic reviews supplied completion evidence without a matching usage record. Other requests appeared through more than one source.

- **Added** — A separate reconciliation layer checks request identity, ownership, model, timing and counters across all projects before applying filters. Qualified Guardian completions can fill gaps. A later primary record supersedes a recovery. The compatibility view reports global conflicts and pending checks.
- **Accuracy** — Mirrors, replays and inherited evidence cannot justify another copy of the same request. A recovered completion alone supplies no generation clock. Totals may rise as missing evidence returns or fall as duplicates are excluded. Unresolved cases stay visible for review.
- **Fixed** — The public Build 2 displays diagnostic codes, clears old warnings on filter changes and distinguishes an uncertain empty result from confirmed zero. The runtime is based on Build 1.
- **Documentation** — The renamed repository includes three language editions, a code reference, installation checks and a cumulative upgrade guide.
- **Known limitations** — Recovery is limited to recognized local formats and supported Guardian evidence. Unsupported or missing records may never be recoverable. An estimate can remain unavailable for a request with known tokens.
- **Upgrade notes** — Close usage tabs and [switch to the new release](docs/upgrading.md). Allow historical checks to finish before comparing totals.

## 3.3.0 · Recover compressed sessions and report missing data

2026-12-14 · Build 2 · [Release](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/tag/v3.3.0) · [Source](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/tree/v3.3.0) · [Compare with 3.2.0](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/compare/v3.2.0...v3.3.0)

Older requests could vanish from a fresh index when Codex replaced a plain session with a compressed copy. This release follows the source through that transition.

- **Added** — **Build 1** adds streaming Zstandard reads for active and archived rollout files, a source catalog and historical timing recovery. **Build 2** adds integrity checks, compatibility details, warnings for unmatched activity and an explicit recheck.
- **Accuracy** — Plain and compressed copies of a logical file share coverage. Replacements are checked before committing changes. A damaged replacement can leave previously indexed totals visible with a warning. Reindexing may restore usage and eligible speed samples. Duplicate suppression can also reduce a total.
- **Known limitations** — Requires built-in Zstandard support for compressed files. Damaged, inaccessible or unrecognized data can remain incomplete. This snapshot contains Build 2 and predates Guardian reconciliation.
- **Upgrade notes** — This historical source snapshot has no separate installer. Keep its files separate from a current installation.

## 3.2.0 · Recover timing across compaction and tool boundaries

2026-12-14 · Build 1 · [Release](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/tag/v3.2.0) · [Source](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/tree/v3.2.0)

The initial GitHub release extended Hybrid for requests whose clocks cross compaction or contain supported tool boundaries.

- **Added** — Recovered S3 and S6 require consistent evidence. An optional Windows S7 path uses corroborating local diagnostic events for a narrow class of tool calls.
- **Accuracy** — The speed ledger tracks eligibility separately from totals. Verified compaction and handler time stay outside the measured generation interval. Coverage can change when timing is recovered or rejected.
- **Known limitations** — S7 is disabled on macOS. Missing diagnostics, unsupported call shapes and ambiguous timings leave gaps. The original GitHub tag and installation assets remain available.
- **Upgrade notes** — The original release and its archives are unchanged. Use the current upgrade guide for compressed history.

## 3.1.0 · Hybrid timing and sample coverage

2026-12-14 · Build 1 · [Release](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/tag/v3.1.0) · [Source](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/tree/v3.1.0) · [Compare with 3.0.0](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/compare/v3.0.0...v3.1.0)

A first-request estimate alone left later eligible requests out of the generation rate. Hybrid makes more usable intervals visible.

- **Added** — Hybrid prefers eligible S3 measurements and can use S6 item intervals when the required timing evidence exists. Legacy S3 stays selectable. Turn details show which observations qualified.
- **Accuracy** — Overlapping intervals count once. Gaps stay outside the measured duration. Filtered averages divide eligible output by eligible seconds and show coverage for both requests and output. Timing can backfill separately from usage.
- **Known limitations** — Incomplete timing and ambiguous boundaries leave samples unavailable. Changing the calculation can change estimated speed without changing usage. This version predates the later diagnostic timing recovery.
- **Upgrade notes** — This historical source snapshot has no separate installer. Keep its files separate from a current installation.

## 3.0.0 · Run the panel with Node.js and stdio

2026-12-13 · Build 1 · [Release](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/tag/v3.0.0) · [Source](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/tree/v3.0.0) · [Compare with 2.1.0](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/compare/v2.1.0...v3.0.0)

The plugin moves indexing out of the separately managed Windows service. Windows migration and native panel checks continued on December 14.

- **Added** — A Node.js stdio bridge serves the embedded UI. A worker thread opens the index on demand. One writer coordinates access for multiple views. The marketplace and plugin identifiers remain stable.
- **Accuracy** — The native runtime drops the launcher, startup scripts and loopback HTTP requirement. It retains the project, model and calendar filters, English UI and first-request speed estimate.
- **Known limitations** — Requires Node.js 24 or later with built-in SQLite and a compatible local plugin host. A portable runtime does not establish native integration on every desktop. This release reads plain sessions.
- **Upgrade notes** — This historical source snapshot has no separate installer. Keep its files separate from a current installation.

## 2.1.0 · Request speed and turn timing

2026-12-13 · Build 1 · [Release](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/tag/v2.1.0) · [Source](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/tree/v2.1.0) · [Compare with 2.0.2](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/compare/v2.0.2...v2.1.0)

This release adds local generation speed estimates and explains when timing is missing.

- **Added** — S3 uses the first request and time to first token. The panel can show the latest eligible request, recent requests or the filtered average. Turn details also distinguish message timing and overall throughput.
- **Accuracy** — The estimator subtracts the wait for the first token and rejects windows shorter than 200 ms. Separating turn time from generation time keeps tool waits from masquerading as first-request model speed.
- **Known limitations** — Requests without credible timing can contribute usage without contributing a speed sample. This Windows release predates the hybrid estimator and compressed input support.
- **Upgrade notes** — This historical snapshot preserves Windows monitor sources with portable registration examples. Use the latest stable package for installation.

## 2.0.2 · Select the current project from the conversation

2026-12-13 · Build 1 · [Release](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/tag/v2.0.2) · [Source](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/tree/v2.0.2) · [Compare with 2.0.1](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/compare/v2.0.1...v2.0.2)

The panel can open on the project associated with the active local conversation.

- **Added** — The bridge uses the host thread identifier to look up a unique match for the initial working directory. Project choice stays editable, including All projects.
- **Accuracy** — Opening a panel previously required selecting a project even when its thread was known. A missing or ambiguous match now keeps the wider view. An explicit selection survives refreshes in that panel.
- **Known limitations** — Automatic selection depends on host metadata and an indexed session. Changing the current directory later does not redefine the initial project. This is still the Windows service architecture.
- **Upgrade notes** — This historical snapshot preserves Windows monitor sources with portable registration examples. Use the latest stable package for installation.

## 2.0.1 · English controls and consistent themes

2026-12-13 · Build 2 · [Release](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/tag/v2.0.1) · [Source](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/tree/v2.0.1) · [Compare with 2.0.0](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/compare/v2.0.0...v2.0.1)

This maintenance release makes the existing usage breakdown easier to read across host themes.

- **Changed** — Build 2 includes English filters, help, legends and request details. Color labels identify the cached and reasoning shares of each bar.
- **Fixed** — Manual Light and Dark choices take precedence over host appearance updates. Automatic mode follows the host. Changing the presentation leaves indexed counters unchanged.
- **Known limitations** — The Windows launcher, local service and manual project selection remain. Theme behavior depends on the host context supplied to the panel.
- **Upgrade notes** — This historical snapshot preserves Windows monitor sources with portable registration examples. Use the latest stable package for installation.

## 2.0.0 · Local usage in the Windows side panel

2026-12-13 · Build 1 · [Release](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/tag/v2.0.0) · [Source](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/tree/v2.0.0)

The first completed Windows panel brings request totals into the coding workspace. The earlier prototype could show a local page but had no verified native tab.

- **Added** — The local marketplace exposes a panel through a stdio bridge. A Windows launcher and loopback service maintain a SQLite index of sessions and archives. The original interface is in Chinese.
- **Accuracy** — Inspect input, cached input, output and reasoning by date, model and project. Cached and reasoning counts are subsets. The panel distinguishes individual usage from cumulative counters.
- **Known limitations** — Marketplace registration made the panel discoverable. This version depends on Windows service tooling and has no generation speed estimator.
- **Upgrade notes** — This historical snapshot preserves Windows monitor sources with portable registration examples. Use the latest stable package for installation.

## 1.0.0 · Early local prototype

2026-12-13 · Development milestone

The original local diagnostic view could display usage, but native panel integration remained incomplete. This entry records an unfinished milestone. There is no accepted stable source snapshot, tag or release for it.
