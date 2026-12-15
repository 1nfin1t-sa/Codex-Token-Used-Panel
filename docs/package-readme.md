# Codex Token Used Panel · 3.4.0

Independent community plugin for a compatible Codex desktop host on Windows or macOS. Install [Node.js 24+](https://nodejs.org/en/download) with built-in SQLite and Zstandard and make sure the desktop app can find `node`. macOS native panel testing is pending. Segmented S7 is Windows-only.

Extract the entire ZIP to its own permanent folder. Keep `.agents`, `.codex-plugin` and `.mcp.json`. Open PowerShell or Terminal **in the folder containing this file**. With the [Codex CLI](https://developers.openai.com/codex/cli/) installed, run the following once.

```sh
node --version
node -p "typeof require('node:sqlite').DatabaseSync"
node -p "typeof require('node:zlib').createZstdDecompress"
codex plugin marketplace add .
codex plugin add usage-local-v1@local-usage-v1
codex plugin list --marketplace local-usage-v1
```

Open a local conversation and choose **＋ → Local Token Usage** in the right tab bar. Restart the desktop app if needed. Check **Settings and help** for Panel 3.4.0 · Build 2 and Speed engine 3.4.0. Use **All projects** and **All dates** if the initial view is empty. Speed is estimated. This panel cannot tell you subscription balances or charges.

The plugin reads local session history and optional diagnostic timing data. It keeps a separate SQLite index and has no analytics backend. Protect the index, project labels and screenshots. To remove, uninstall the plugin and then remove its dedicated marketplace. Keep the original Codex data. See the [full guide](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/blob/v3.4.0/docs/installation.md) and [privacy policy](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/blob/v3.4.0/PRIVACY.md). The MIT license and notices are included in LICENSE and THIRD_PARTY_NOTICES.md.

## 简体中文

使用支持本地插件和 MCP Apps 的 Codex 桌面客户端，安装 Node.js 24 以上版本。完整解压到固定目录并保留隐藏文件，在本文件所在目录执行上方命令。打开本地会话后，在右侧选择 **＋ → Local Token Usage**。如果统计不完整，请先查看诊断代码。macOS 原生面板仍待验证，S7 仅在 Windows 启用。[安装与卸载](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/blob/v3.4.0/README.zh-CN.md)

## 繁體中文

請在支援本機外掛與 MCP Apps 的 Codex 桌面環境安裝 Node.js 24 以上，確認桌面程式能找到 node。將完整 ZIP 解壓到專用固定目錄，保留所有隱藏檔案。在本說明檔的目錄用 PowerShell 或終端機執行上方指令。開啟本機對話，在右側分頁按 **＋ → Local Token Usage**。未出現時請重新開啟桌面程式。外掛會在本機建立獨立索引。估速受資料完整性影響，macOS 原生面板仍待驗證，S7 僅在 Windows 啟用。[中文操作與移除說明](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/blob/v3.4.0/README.zh-TW.md)
