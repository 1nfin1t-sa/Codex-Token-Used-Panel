# Codex Token Used Panel v3.3.0 — Recover compressed sessions and report missing data

**Historical source release · 3.3.0 · Build 2**  
Original completion 2026-12-14. This archive was published later to preserve the project history. For a supported installation use the [latest stable release](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/latest).

## Overview

Older requests could vanish from a fresh index when Codex replaced a plain session with a compressed copy. This release follows the source through that transition.

## What’s new

**Build 1** adds streaming Zstandard reads for active and archived rollout files, a source catalog and historical timing recovery. **Build 2** adds integrity checks, compatibility details, warnings for unmatched activity and an explicit recheck.

## Improvements and accuracy

Plain and compressed copies of a logical file share coverage. Replacements are checked before committing changes. A damaged replacement can leave previously indexed totals visible with a warning. Reindexing may restore usage and eligible speed samples. Duplicate suppression can also reduce a total.

## Compatibility and known limitations

Requires built-in Zstandard support for compressed files. Damaged, inaccessible or unrecognized data can remain incomplete. This snapshot contains Build 2 and predates Guardian reconciliation.

## Privacy and security

Indexing runs locally. The bridge serves the panel over stdio. Usage metadata remains sensitive even when message text is excluded.

## Upgrade notes

Keep this archive for inspection. Use the [current installation guide](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/blob/main/docs/installation.md) for a new setup. Avoid concurrent writers from different releases.

## Source code

This snapshot preserves the released marketplace descriptor and complete plugin runtime. It omits machine-specific deployment tooling and local indexes. The native panel needs a compatible Codex host and Node.js 24+ with SQLite.

[Browse v3.3.0](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/tree/v3.3.0) · [ZIP](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/archive/refs/tags/v3.3.0.zip) · [tar.gz](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/archive/refs/tags/v3.3.0.tar.gz)

[MIT license](LICENSE) · [Attribution](THIRD_PARTY_NOTICES.md)
