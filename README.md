# Codex Token Used Panel v2.0.0 — Local usage in the Windows side panel

**Historical source release · 2.0.0 · Build 1**  
Original completion 2026-12-13. This archive was published later to preserve the project history. For a supported installation use the [latest stable release](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/latest).

## Overview

The first completed Windows panel brings request totals into the coding workspace. The earlier prototype could show a local page but had no verified native tab.

## What’s new

The local marketplace exposes a panel through a stdio bridge. A Windows launcher and loopback service maintain a SQLite index of sessions and archives. The original interface is in Chinese.

## Improvements and accuracy

Inspect input, cached input, output and reasoning by date, model and project. Cached and reasoning counts are subsets. The panel distinguishes individual usage from cumulative counters.

## Compatibility and known limitations

Marketplace registration made the panel discoverable. This version depends on Windows service tooling and has no generation speed estimator.

## Privacy and security

Legacy scripts can modify Windows integration and startup settings. The service used a local loopback connection. Treat usage indexes and directory labels as sensitive.

## Upgrade notes

Keep this archive for inspection. Use the [current installation guide](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/blob/main/docs/installation.md) for a new setup. Keep legacy service files separate from the new plugin.

## Source code

The original Windows monitor sources include the C# launcher, Node service, bridge, maintenance scripts and UI. The registration examples use portable placeholders for machine-specific locations. The service and manifest version stays at 2.0.0 across this line. The release number identifies the panel revision. No executable, installation state or host setup is bundled. The scripts expect a managed legacy installation and should not be run from this archive.

[Browse v2.0.0](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/tree/v2.0.0) · [ZIP](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/archive/refs/tags/v2.0.0.zip) · [tar.gz](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/archive/refs/tags/v2.0.0.tar.gz)

[MIT license](LICENSE) · [Attribution](THIRD_PARTY_NOTICES.md)
