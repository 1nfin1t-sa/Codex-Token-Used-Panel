# Codex Token Used Panel v2.0.2 — Select the current project from the conversation

**Historical source release · 2.0.2 · Build 1**  
Original completion 2026-12-13. This archive was published later to preserve the project history. For a supported installation use the [latest stable release](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/latest).

## Overview

The panel can open on the project associated with the active local conversation.

## What’s new

The bridge uses the host thread identifier to look up a unique match for the initial working directory. Project choice stays editable, including All projects.

## Improvements and accuracy

Opening a panel previously required selecting a project even when its thread was known. A missing or ambiguous match now keeps the wider view. An explicit selection survives refreshes in that panel.

## Compatibility and known limitations

Automatic selection depends on host metadata and an indexed session. Changing the current directory later does not redefine the initial project. This is still the Windows service architecture.

## Privacy and security

Legacy scripts can modify Windows integration and startup settings. The service used a local loopback connection. Treat usage indexes and directory labels as sensitive.

## Upgrade notes

Keep this archive for inspection. Use the [current installation guide](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/blob/main/docs/installation.md) for a new setup. Keep legacy service files separate from the new plugin.

## Source code

The original Windows monitor sources include the C# launcher, Node service, bridge, maintenance scripts and UI. The registration examples use portable placeholders for machine-specific locations. The service and manifest version stays at 2.0.0 across this line. The release number identifies the panel revision. No executable, installation state or host setup is bundled. The scripts expect a managed legacy installation and should not be run from this archive.

[Browse v2.0.2](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/tree/v2.0.2) · [ZIP](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/archive/refs/tags/v2.0.2.zip) · [tar.gz](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/archive/refs/tags/v2.0.2.tar.gz)

[MIT license](LICENSE) · [Attribution](THIRD_PARTY_NOTICES.md)
