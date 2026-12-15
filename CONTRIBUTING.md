# Contributing

Start from a clean checkout and Node.js 24 or newer with built-in SQLite. The plugin runs directly from source. No package install, Codex account or API key is required for the core checks.

```sh
node --no-warnings --test "tests/synthetic/*.test.js"
node tools/package.js
```

The tests create their own temporary homes, logs and indexes. They start a real stdio server with an explicit synthetic environment. Never point tests at a personal Codex home. The [packager](tools/package.js) uses an explicit file list, fixed ZIP fields and unmodified file bytes. Rebuild from the same tag to compare the ZIP and `dist/SHA256SUMS` with a release.

## Dashboard previews

[The fixture](tests/synthetic/fixture.js) generates three example projects with a fixed UTC calendar. The optional [renderer](tools/preview.js) loads the MCP resource in an offline frame, runs the real query and exercises filters, history, themes, calculated rates and narrow widths. The parent emulates the host and supplies a synthetic check time.

The [example workspace](tools/workspace.html) is a static 16:10 desktop mockup. Its fictional coding session sits beside the real plugin in a 369 px iframe. Run `node --no-warnings tools/preview.js --workspace-only` to rebuild just the README cover. Keep the project label in the mockup consistent with the selected synthetic project.

To regenerate PNGs, use a disposable development checkout with [Playwright](https://playwright.dev/) and Chromium available. These optional developer dependencies are outside the plugin and release archive. One way to prepare that checkout is shown below.

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node --no-warnings tools/preview.js
```

An existing Chromium executable can be selected with `PREVIEW_BROWSER`. OS fonts and browser versions can affect pixels. Review visible content and PNG metadata before committing. Never capture a live usage tab for documentation.

## Pull requests

- Keep runtime changes focused. Explain any changes to counting, timing, fallback and local storage. Include synthetic examples with expected arithmetic.
- Exercise empty data, inconsistent clocks and relevant platforms. State which desktop environments you actually tried.
- Update both READMEs when user-visible behavior changes. Keep the plugin layout and the package allowlist in sync.
- Inspect the staged diff and file list. Exclude indexes, session files, raw commands, personal paths, identifiers, logs, private notes and generated release archives. Read the [reporting policy](SECURITY.md).

Contributions are distributed under the [project MIT license](LICENSE). Retain [upstream attribution](THIRD_PARTY_NOTICES.md).

## Before publication

Review the [release procedure](docs/release-process.md). Include tests for duplicate sources, missing evidence and filtered views when changing accounting. Run the offline preview to check diagnostic codes, unknown totals, retries and recovery. Keep all session fixtures fictional. Use the language links in each README to check parity.
