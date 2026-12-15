# Install, update and remove

[English](../README.md) · [简体中文](../README.zh-CN.md) · [繁體中文](../README.zh-TW.md) · [Open the dashboard](usage.md) · [Troubleshooting](troubleshooting.md)

Use a local Windows or macOS account, [Node.js 24 or newer](https://nodejs.org/en/download) with built-in SQLite and Zstandard, and a desktop Codex host with local plugins, local execution and MCP Apps panels. The command examples use the [Codex CLI](https://developers.openai.com/codex/cli/) and the same Codex home as the desktop app. Managed environments can restrict local plugins. Check [platform support](platform-support.md) before installing.

## Check the runtime

Run these in PowerShell or macOS Terminal. Expect Node v24 or newer, `function` and a plugin command with `marketplace` and `add`. A SQLite warning on some Node builds is harmless if the check succeeds.

```sh
node --version
node -p "typeof require('node:sqlite').DatabaseSync"
node -p "typeof require('node:zlib').createZstdDecompress"
codex plugin --help
codex plugin marketplace list
```

A terminal and desktop app can have different search paths. Check `Get-Command node` on Windows or `command -v node` on macOS. Prefer a stable Node installation visible to desktop applications. Fully quit and reopen the desktop app after changing the runtime. Opening the panel and seeing the engine version verifies the host can actually start Node.

Choose **one** source below. If `local-usage-v1` already points to a different installation, check that installation before changing anything. These instructions assume a clean install or an update of this distribution. They do not migrate custom installations.

## GitHub marketplace

With Git and a compatible CLI, run these commands in either shell. The reference pins the catalog and plugin to this release.

```sh
codex plugin marketplace add 1nfin1t-sa/Codex-Token-Used-Panel --ref v3.4.0
codex plugin add usage-local-v1@local-usage-v1
codex plugin list --marketplace local-usage-v1
```

Fetching the repository contacts GitHub. The installed analytics runtime works locally. See OpenAI's [marketplace source reference](https://developers.openai.com/plugins/build/plugins) and [plugin guide](https://learn.chatgpt.com/docs/plugins). This project is a community marketplace, separate from the public plugin directory.

## Release ZIP

Download [codex-token-used-panel-3.4.0.zip](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/download/v3.4.0/codex-token-used-panel-3.4.0.zip) and [SHA256SUMS](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/download/v3.4.0/SHA256SUMS) from the same [release](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/tag/v3.4.0). The checksum applies to the named installer archive. GitHub's automatic source archives have different bytes and include developer files.

Open a terminal in the download folder. Use an empty destination and keep it in place. If the checksum differs, stop. A matching hash checks file integrity against the published digest. It does not authenticate the publisher by itself.

### Windows PowerShell

```powershell
$zip = 'codex-token-used-panel-3.4.0.zip'
$expected = ((Get-Content -LiteralPath .\SHA256SUMS -Raw) -split '\s+')[0]
if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $expected) { throw 'Checksum mismatch' }
$folder = Join-Path $HOME 'Codex Plugins\Local Token Usage'
if (Test-Path -LiteralPath $folder) { throw 'Choose an empty destination' }
Expand-Archive -LiteralPath $zip -DestinationPath $folder
codex plugin marketplace add "$folder"
codex plugin add usage-local-v1@local-usage-v1
codex plugin list --marketplace local-usage-v1
```

### macOS Terminal

```sh
folder="$HOME/Codex Plugins/Local Token Usage"
shasum -a 256 -c SHA256SUMS &&
  test ! -e "$folder" &&
  mkdir -p "$folder" &&
  unzip -q codex-token-used-panel-3.4.0.zip -d "$folder" &&
  codex plugin marketplace add "$folder" &&
  codex plugin add usage-local-v1@local-usage-v1 &&
  codex plugin list --marketplace local-usage-v1
```

**Using a file manager** also works. Extract the whole archive into a dedicated folder. Locate the root with `README.md`, `.agents/plugins/marketplace.json` and `plugins/usage-local-v1/` side by side. Keep hidden entries including `.codex-plugin` and `.mcp.json`. In that root run `codex plugin marketplace add .`. You can install **Local Token Usage** from the configured marketplace in the desktop Plugins directory when supported, or use the `plugin add` command above. Do not register the inner plugin folder.

**Developers** can clone the repository, check out the desired tag and register the clone's root the same way. Review code changes before refreshing a marketplace. The runtime needs no npm install.

## Verify

1. Check for `usage-local-v1@local-usage-v1` version 3.4.0 and an enabled installation. Use `codex plugin list --marketplace local-usage-v1 --json` for details. Keep the output private because it may include local paths.
2. Start a supported local conversation. In the right-hand New tab area choose **＋ → Local Token Usage**. Reopen the app if the entry has not appeared.
3. Open **Settings and help** with the sliders button. Look for **Panel 3.4.0 · Build 2** near the bottom and **Speed engine 3.4.0** below the calculation selector. The first scan can take time.

## Update

Read the [upgrade and rollback procedure](upgrading.md) before switching releases or moving from an older repository URL.

Close usage panels first. Read the target release notes. Keep any backups private. A pinned Git source stays on its ref. To change tags or switch between a ZIP and Git, remove this plugin and its dedicated marketplace as below, then register the new release from a fresh location. Keep the separate data directory if you want continuity.

For a Git marketplace tracking a moving branch, `codex plugin marketplace upgrade local-usage-v1` refreshes the catalog. For a local source, update the dedicated source folder with the complete verified package. Refresh the plugin in the desktop app, or remove and add the plugin again from the refreshed source. Restart at a convenient time and verify both versions. Avoid running different writers against the same index.

## Disable or remove

Close all panels. To pause use, disable **Local Token Usage** in Plugins when that control is available. To uninstall, run the following. Remove the marketplace only if it belongs solely to this installation.

```sh
codex plugin remove usage-local-v1@local-usage-v1
codex plugin marketplace remove local-usage-v1
```

You may now remove the dedicated extracted folder. The monitor's [local index](../PRIVACY.md#storage-and-removal) is separate and can be retained. To erase it, exit all clients and remove only the correct monitor **data** directory. Leave the rest of the monitor root and all Codex sources untouched.
