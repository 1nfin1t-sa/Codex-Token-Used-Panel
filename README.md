# Codex Token Used Panel v3.1.0 — Hybrid timing and sample coverage

**Historical source release · 3.1.0 · Build 1**  
Original completion 2026-12-14. This archive was published later to preserve the project history. For a supported installation use the [latest stable release](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/latest).

## Overview

A first-request estimate alone left later eligible requests out of the generation rate. Hybrid makes more usable intervals visible.

## What’s new

Hybrid prefers eligible S3 measurements and can use S6 item intervals when the required timing evidence exists. Legacy S3 stays selectable. Turn details show which observations qualified.

## Improvements and accuracy

Overlapping intervals count once. Gaps stay outside the measured duration. Filtered averages divide eligible output by eligible seconds and show coverage for both requests and output. Timing can backfill separately from usage.

## Compatibility and known limitations

Incomplete timing and ambiguous boundaries leave samples unavailable. Changing the calculation can change estimated speed without changing usage. This version predates the later diagnostic timing recovery.

## Privacy and security

Indexing runs locally. The bridge serves the panel over stdio. Usage metadata remains sensitive even when message text is excluded.

## Upgrade notes

Keep this archive for inspection. Use the [current installation guide](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/blob/main/docs/installation.md) for a new setup. Avoid concurrent writers from different releases.

## Source code

This snapshot preserves the released marketplace descriptor and complete plugin runtime. It omits machine-specific deployment tooling and local indexes. The native panel needs a compatible Codex host and Node.js 24+ with SQLite.

[Browse v3.1.0](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/tree/v3.1.0) · [ZIP](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/archive/refs/tags/v3.1.0.zip) · [tar.gz](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/archive/refs/tags/v3.1.0.tar.gz)

[MIT license](LICENSE) · [Attribution](THIRD_PARTY_NOTICES.md)
