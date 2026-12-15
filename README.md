# Codex Token Used Panel v3.0.0 — Run the panel with Node.js and stdio

**Historical source release · 3.0.0 · Build 1**  
Original completion 2026-12-13. This archive was published later to preserve the project history. For a supported installation use the [latest stable release](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/latest).

## Overview

The plugin moves indexing out of the separately managed Windows service. Windows migration and native panel checks continued on December 14.

## What’s new

A Node.js stdio bridge serves the embedded UI. A worker thread opens the index on demand. One writer coordinates access for multiple views. The marketplace and plugin identifiers remain stable.

## Improvements and accuracy

The native runtime drops the launcher, startup scripts and loopback HTTP requirement. It retains the project, model and calendar filters, English UI and first-request speed estimate.

## Compatibility and known limitations

Requires Node.js 24 or later with built-in SQLite and a compatible local plugin host. A portable runtime does not establish native integration on every desktop. This release reads plain sessions.

## Privacy and security

Indexing runs locally. The bridge serves the panel over stdio. Usage metadata remains sensitive even when message text is excluded.

## Upgrade notes

Keep this archive for inspection. Use the [current installation guide](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/blob/main/docs/installation.md) for a new setup. Avoid concurrent writers from different releases.

## Source code

This snapshot preserves the released marketplace descriptor and complete plugin runtime. It omits machine-specific deployment tooling and local indexes. The native panel needs a compatible Codex host and Node.js 24+ with SQLite.

[Browse v3.0.0](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/tree/v3.0.0) · [ZIP](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/archive/refs/tags/v3.0.0.zip) · [tar.gz](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/archive/refs/tags/v3.0.0.tar.gz)

[MIT license](LICENSE) · [Attribution](THIRD_PARTY_NOTICES.md)
