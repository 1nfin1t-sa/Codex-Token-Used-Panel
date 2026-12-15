<p align="center"><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a></p>

<h1 align="center">Codex Token Used Panel</h1>
<p align="center"><strong>Understand your token usage. Keep your history on your computer.</strong></p>
<p align="center">Compare projects, models, cache hits and estimated generation speed in a Codex side panel.</p>
<p align="center"><a href="https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/latest">Latest release</a> · <a href="#installation">Install</a> · <a href="#getting-started">Usage</a> · <a href="docs/generation-speed.md">Speed guide</a> · <a href="PRIVACY.md">Privacy</a></p>

<p align="center"><a href="docs/platform-support.md"><img src="docs/images/overview.svg" alt="MIT · Node.js 24+ · Windows · macOS (S7 disabled) · Local only"></a></p>

[![Simulated Codex workspace with a book search code diff on the left and Local Token Usage in a narrow tab on the right](docs/images/workspace.png)](docs/images/workspace.png)

Choose **＋ → Local Token Usage** in the right tab bar to see project usage alongside your code.

*The Codex workspace, project and conversation are simulated. The right panel runs the real plugin with synthetic data. This independent community plugin is unaffiliated with OpenAI.*

## Why use it?

A single turn can trigger several model requests. See how much input came from cache, how much output went to reasoning and which requests have enough timing evidence to estimate speed. Install once per local account and Codex home. Open the panel from any supported local conversation.

- **Compare projects.** Start with the conversation's initial directory when the host supplies a reliable match. Switch to All projects, including archived activity.
- **Inspect a turn.** Filter by local date and model, then expand individual requests for sources, counters, timing and exclusions.
- **Stay in your workflow.** No prompt, terminal command, localhost URL or separate background service is needed to view the installed panel. Follow Codex or select Light or Dark.

<details>
<summary>See wide dark and light panels, filters and an expanded turn</summary>

[![Dark dashboard with synthetic input, cache hits and latest eligible speed](docs/images/dashboard-dark.png)](docs/images/dashboard-dark.png)

[![Light mode with filtered average](docs/images/dashboard-light.png)](docs/images/dashboard-light.png)

[![Project, model and custom dates with two requests](docs/images/history.png)](docs/images/history.png)

</details>

<details>
<summary>Compare Hybrid, Legacy S3 and a narrow panel</summary>

| Hybrid | Legacy S3 | Compact view |
|:---:|:---:|:---:|
| [![Hybrid](docs/images/hybrid.png)](docs/images/hybrid.png) | [![Legacy S3](docs/images/legacy.png)](docs/images/legacy.png) | [![Last 10 requests](docs/images/compact.png)](docs/images/compact.png) |

</details>

## What’s new in 3.4.0

The panel reconciles Guardian reviews before applying filters, displays diagnostic codes and distinguishes missing evidence from confirmed zero usage.

Upgrading from 3.2? This release also reads compressed sessions, rechecks incomplete history and reconciles automatic reviews. See the [changelog](CHANGELOG.md), [upgrade steps](docs/upgrading.md) and [security policy](SECURITY.md).

## Where do the numbers come from?

Codex writes structured events to local sessions and archives. The plugin reads supported `.jsonl` and Zstandard `.jsonl.zst` files. They can contain conversation text. The index stores statistics, models, times, project labels, aliases and evidence for matching events. It does not keep a transcript or estimate tokens from text length.

1. Validate the event shape, required counters and their relationships. Prefer per-request usage records. Check older individual counters and qualifying Guardian completions against stronger evidence.
2. Reconcile request identities globally, exclude known copies and inherited activity, then filter the local index by project, date and model. Inspect requests and turns in the panel.
3. Estimate speed separately when output and timing agree. A request with known tokens can lack a valid speed.

### When numbers look incomplete

A healthy selection with no matches shows **0**. An empty result with uncertain coverage shows **N/A**. Confirmed values may remain visible with a warning and the last check time. Use **View details** to read the diagnostic code and **Check again** when offered. Check the filters and the matching plugin builds before troubleshooting.

Codex may change formats without notice. Some changes can escape detection. An updated reader or parser can reindex surviving, verifiable evidence. Deleted records and missing timing may be irrecoverable. These local statistics cannot establish server-wide usage, charges or plan limits.

[Sources](docs/data-sources.md) · [Reconciliation](docs/usage-reconciliation.md) · [Compatibility](docs/compatibility.md) · [Diagnostic codes](docs/diagnostics.md)

## Privacy by design

The plugin reads local session files and optional diagnostic timing metadata. It keeps a separate SQLite index on your computer. It sends no history to an analytics service and makes no model calls. There is no plugin telemetry, cloud database, extra account, monitoring subscription, API key or OAuth flow. Codex itself still uses its own services and policies.

Project labels, model names, activity times, counts and linkable aliases remain sensitive. Protect the index and avoid sharing real screenshots. [What is read, stored and removable](PRIVACY.md)

## Installation

Use a compatible desktop Codex host with local plugins and MCP Apps. Install [Node.js 24+](https://nodejs.org/en/download) with built-in SQLite and Zstandard and make sure the desktop app can find `node`. No npm packages are required by the plugin.

| Platform | Scope |
|---|---|
| Windows | Local indexing, both calculations and supported S7. The public ZIP and stdio run in isolation. Native desktop verification for this build is pending. |
| macOS | Same Node architecture with S3, S6 and verified recovery. S7 is disabled. Native panel verification is pending. |

[Platform matrix](docs/platform-support.md) · [Automated checks](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/actions/workflows/ci.yml)

**From GitHub** · With Git and the [Codex CLI](https://developers.openai.com/codex/cli/), run once in PowerShell or Terminal. If you already use `local-usage-v1`, review [updating](docs/upgrading.md) first.

```sh
node --version
codex plugin marketplace add 1nfin1t-sa/Codex-Token-Used-Panel --ref v3.4.0
codex plugin add usage-local-v1@local-usage-v1
codex plugin list --marketplace local-usage-v1
```

**From a ZIP** · Download the [3.4.0 installer](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/download/v3.4.0/codex-token-used-panel-3.4.0.zip) and [SHA256SUMS](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/download/v3.4.0/SHA256SUMS). [Verify and extract](docs/installation.md#release-zip) to a permanent local folder. Preserve hidden files. In the folder that contains `.agents`, `plugins` and the installation README, run the following instead of the GitHub commands.

```sh
codex plugin marketplace add .
codex plugin add usage-local-v1@local-usage-v1
```

## Getting started

1. Open a local conversation. Choose **＋ → Local Token Usage** in the right-hand New tab area. Reopen the desktop app if needed.
2. In **Settings and help**, confirm **Panel 3.4.0 · Build 2** and **Speed engine 3.4.0**. Allow time for the first index.
3. Choose **Date**, **Model** and **Project**. Try **All dates** and **All projects** for the broadest view. Without reliable host context, automatic selection may be unavailable.
4. Open **Turn history** to inspect the requests behind the numbers. Expanding a turn includes requests outside the selected dates or models. The dashboard summary remains filtered.

[Panel walkthrough](docs/usage.md) · [Troubleshooting and FAQ](docs/troubleshooting.md)

## Token accounting

| Metric | How to read it |
|---|---|
| Input | Cached + uncached. Uncached = input − cached. |
| Cache hit rate | Cached input / input × 100%. Zero input gives N/A. |
| Output | Reasoning + non-reasoning. The latter can include tool parameters. |
| Total | Expected input + output. The recorded total is preserved and inconsistencies are flagged. |

Count each subset once. In the API Playground example above, 86,220 input tokens plus 4,888 output tokens give 91,108 total. Local data can be incomplete. It cannot tell you your bill or remaining plan quota. [Accounting and deduplication](docs/token-accounting.md)

## Generation speed

**Estimated tokens/s = eligible output tokens ÷ eligible generation seconds.** Output includes reported reasoning. The estimate uses local events and can reflect buffering. It cannot isolate server decoding or predict how quickly text appears.

### Hybrid vs Legacy S3

| | Hybrid (Recommended) | Legacy S3 |
|---|---|---|
| Best for | Everyday work and multi-step tasks | Comparing first requests with the same TTFT definition |
| First request | Retains a valid S3 estimate | Time from turn start plus first-token wait to output end |
| Later requests | Complete model clocks can qualify | The first wait cannot be reused |
| Tool generation | Eligible S3 or tightly matched Windows S7 | A verified first call can be an endpoint |
| Coverage | Can include more requests | Usually a narrower sample |

```text
Hybrid selects one clock per request
S3 → S6 → Recovered S6 → S7 → Pending or N/A

Synthetic example · Windows S7
[reasoning 1.5 s]  gap 0.5 s  [tool generation 2.5 s]  execution 6 s
      counted        skipped          counted              skipped
160 output tokens / 4 seconds = 40 t/s
```

S6 merges verified reasoning and message intervals. Recovered S6 keeps qualifying windows on either side of a verified context compaction. S7 requires one fully matched Windows `custom_tool_call`. More samples can change the average in either direction. Check coverage before comparing numbers. [Formulas, safety checks and worked comparison](docs/generation-speed.md#hybrid-vs-legacy-s3)

### Speed modes

**Calculation** selects timing evidence. **Speed mode** selects eligible requests within the current filters.

- **Latest request** shows the newest eligible sample. Check its timestamp and any newer skipped requests.
- **Last 10 requests** takes up to ten eligible samples.
- **Filtered average** takes every eligible request across all history pages.

Both averages divide summed output by summed time. Settings show request and output coverage. Pending timing can become available later. N/A means no eligible measurement is available. Missing timing does not remove usage. [Sample selection and full-turn rules](docs/generation-speed.md#speed-modes)

## How it works

A Node stdio MCP server serves the panel. An on-demand worker incrementally indexes local sessions and archives, suppresses duplicate and inherited events and reconciles timing evidence. Panels for one source share the index. [Data sources](docs/data-sources.md) · [Architecture](docs/architecture.md) · [Runtime source](plugins/usage-local-v1/)

## Updating and uninstalling

Read the [update guide](docs/upgrading.md) before changing a pinned release. Close the panels and disable the plugin in Plugins to pause it. To uninstall and remove this dedicated marketplace, use the commands below.

```sh
codex plugin remove usage-local-v1@local-usage-v1
codex plugin marketplace remove local-usage-v1
```

The index stays in the monitor's `data` folder. Keep it or follow [storage and removal](PRIVACY.md#storage-and-removal) after closing all clients. Preserve Codex sessions and logs.

## Development

Use a source checkout with Node.js 24+. Tests create synthetic data in isolated directories. The packager writes the installation archive and SHA256SUMS to `dist/`.

```sh
node --no-warnings --test "tests/synthetic/*.test.js"
node tools/package.js
```

[Contributing and preview generation](CONTRIBUTING.md) · [Safe reporting](SECURITY.md)

## License and acknowledgments

[MIT](LICENSE). Built on [codex-monitor](https://github.com/falyx6851-byte/codex-monitor) by falyx6851-byte, with modifications by [1nfin1t-sa](https://github.com/1nfin1t-sa). [Third-party notices](THIRD_PARTY_NOTICES.md)
