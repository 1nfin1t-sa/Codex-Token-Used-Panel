# Codex Token Used Panel v2.1.0 — Request speed and turn timing

**Historical source release · 2.1.0 · Build 1**  
Original completion 2026-12-13. This archive was published later to preserve the project history. For a supported installation use the [latest stable release](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/latest).

## Overview

This release adds local generation speed estimates and explains when timing is missing.

## What’s new

S3 uses the first request and time to first token. The panel can show the latest eligible request, recent requests or the filtered average. Turn details also distinguish message timing and overall throughput.

## Improvements and accuracy

The estimator subtracts the wait for the first token and rejects windows shorter than 200 ms. Separating turn time from generation time keeps tool waits from masquerading as first-request model speed.

## Compatibility and known limitations

Requests without credible timing can contribute usage without contributing a speed sample. This Windows release predates the hybrid estimator and compressed input support.

## Privacy and security

Legacy scripts can modify Windows integration and startup settings. The service used a local loopback connection. Treat usage indexes and directory labels as sensitive.

## Upgrade notes

Keep this archive for inspection. Use the [current installation guide](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/blob/main/docs/installation.md) for a new setup. Keep legacy service files separate from the new plugin.

## Source code

The original Windows monitor sources include the C# launcher, Node service, bridge, maintenance scripts and UI. The registration examples use portable placeholders for machine-specific locations. The service and manifest version stays at 2.0.0 across this line. The release number identifies the panel revision. No executable, installation state or host setup is bundled. The scripts expect a managed legacy installation and should not be run from this archive.

[Browse v2.1.0](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/tree/v2.1.0) · [ZIP](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/archive/refs/tags/v2.1.0.zip) · [tar.gz](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/archive/refs/tags/v2.1.0.tar.gz)

[MIT license](LICENSE) · [Attribution](THIRD_PARTY_NOTICES.md)
