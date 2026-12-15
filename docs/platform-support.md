# Platform support · 3.4.0

The plugin uses Node.js 24+ built-ins, including `node:sqlite`, Zstandard streams, worker threads and filesystem APIs. Both targets require local files, a desktop host that runs the plugin locally, and support for MCP Apps tab entrypoints. CLI installation alone cannot display this dashboard.

| Capability | Windows | macOS |
|---|---|---|
| Session parsing, archive moves, filters and incremental SQLite | Exercised locally with synthetic input | Portable code and matrix tests |
| Hybrid, Legacy S3 and Recovered S6 | Synthetic regression tests | Same algorithms and matrix tests |
| S7 segmented timing | Enabled for a fully matched single custom call | Disabled by platform guard, other eligible methods remain |
| Local marketplace and ZIP | Isolated CLI installation checked | Layout supported, CLI installation needs a Mac check |
| MCP stdio and embedded resource | Launched from a clean extracted archive | Matrix test starts stdio and reads resource |
| Theme, filters and responsive layout | Offline Chromium previews and assertions | Shared HTML/CSS, native rendering unverified |
| Native desktop tab | Isolated CLI, MCP and browser checks do not verify the native tab. This public build needs a desktop check. | Native desktop verification pending |

The [CI definition](../.github/workflows/ci.yml) targets Windows and macOS with Node 24 and 26. Check [actual workflow results](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/actions/workflows/ci.yml) for the commit of interest. A matrix target alone is no evidence of a passing run. Jobs exercise the Node process, synthetic logs, manifests and package. They do not log in to Codex or operate a desktop window.

The source is local to one account and one Codex home. Remote workspaces, browser-only clients, mobile, network shares and hosts without the required panel integration are outside the tested scope. Missing logs, changing formats and marketplace policies can reduce functionality. See [diagnostics](troubleshooting.md).
