<p align="center"><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a></p>

<h1 align="center">Codex Token Used Panel</h1>
<p align="center"><strong>看懂 Token 用量，让记录留在自己的电脑。</strong></p>
<p align="center">在 Codex 侧边面板比较项目、模型、缓存命中率与估算生成速度。</p>
<p align="center"><a href="https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/latest">最新版本</a> · <a href="#安装">安装</a> · <a href="#打开与使用">使用</a> · <a href="docs/generation-speed.md">计时原理</a> · <a href="PRIVACY.md">隐私</a></p>

<p align="center"><a href="docs/platform-support.md"><img src="docs/images/overview.svg" alt="MIT · Node.js 24+ · Windows · macOS (S7 disabled) · Local only"></a></p>

[![模拟 Codex 工作区，左侧修改书目搜索代码，右侧打开窄版 Local Token Usage 面板](docs/images/workspace.png)](docs/images/workspace.png)

在 Codex 右侧标签栏选择 **＋ → Local Token Usage**，就能一边写程序，一边查看目前项目的用量。

*工作区为模拟画面，项目与对话均为虚构。右侧面板使用正式插件与合成数据渲染。此社区插件与 OpenAI 无官方从属或认证关系。*

## 能看出什么

一个轮次可能包含多次模型请求。面板可以看出输入有多少命中缓存、输出有多少用于推理，以及哪些请求有足够证据估算生成速度。同一个操作系统账号与 Codex 数据目录只需安装一次，即可在支持的本地对话打开。

- **比较项目**。宿主提供可靠的对话数据时，面板会尝试选取对话开始时的工作目录。可切换到 All projects 查看跨项目及归档记录。
- **查看轮次**。依本地日期与模型筛选，再展开个别请求，查阅来源、用量、计时与排除原因。
- **直接在 Codex 使用**。安装后打开面板不需要输入提示词、执行终端命令、输入 localhost 网址或另启后台服务。可跟随 Codex 主题，或指定浅色与深色。

<details>
<summary>查看宽版深色与浅色面板、筛选和轮次详情</summary>

[![深色模式，合成数据显示缓存率与最近合格请求](docs/images/dashboard-dark.png)](docs/images/dashboard-dark.png)

[![浅色界面的筛选平均值](docs/images/dashboard-light.png)](docs/images/dashboard-light.png)

[![依项目、模型及日期筛选的轮次详情](docs/images/history.png)](docs/images/history.png)

</details>

<details>
<summary>并排查看 Hybrid、Legacy S3 与窄面板</summary>

| Hybrid | Legacy S3 | 窄面板 |
|:---:|:---:|:---:|
| [![Hybrid](docs/images/hybrid.png)](docs/images/hybrid.png) | [![Legacy S3](docs/images/legacy.png)](docs/images/legacy.png) | [![Last 10 requests](docs/images/compact.png)](docs/images/compact.png) |

</details>

## 3.4.0 更新重点

新版在套用筛选前先核对 Guardian 自动审查请求。兼容性警告会显示可查询的代码，并区分数据不足与已确认的零用量。

从 3.2 升级的用户也能读取压缩会话、重新检查不完整的历史记录，并核对自动审查用量。请参阅[历次更新](CHANGELOG.md)、[升级步骤](docs/upgrading.md)与[安全政策](SECURITY.md)。

## 用量数字从哪里来

Codex 会将结构化事件写入本地一般与归档会话。插件读取支持的 `.jsonl` 和 Zstandard 压缩的 `.jsonl.zst` 文件。源文件可能含对话文字。索引保留统计字段、模型、时间、项目标签、标识符别名与配对证据，不保存对话全文，也不靠字数推算 Token。

1. 检查事件结构、必要字段与数值关系。优先使用逐笔请求记录，再核对旧格式的单次计数和符合条件的 Guardian 自动审查事件。
2. 跨来源核对请求身份，排除已辨认的重复及继承数据，再依项目、日期、模型筛选本地索引。面板可展开轮次与请求。
3. 另外依可靠的输出和时间证据估算速度。有 Token 记录仍可能缺少有效计时。

### 数字看起来不完整时

数据正常但筛选后没有匹配项时会显示 **0**。数据覆盖范围不确定且没有已确认用量时显示 **N/A**。已确认的数值可能连同警告与上次检查时间保留。按 **View details** 查看诊断代码，若有 **Check again** 可重新检查。也请核对筛选条件和各组件的版本。

Codex 日后可能调整格式，部分变动难以检测。更新读取器或解析器后，可重新索引仍存在且能验证的数据。已删除的记录与缺失的计时未必能恢复。本地统计无法代表完整的服务器用量、官方账单或方案额度。

[数据来源](docs/data-sources.md) · [用量对账](docs/usage-reconciliation.md) · [兼容性](docs/compatibility.md) · [诊断代码](docs/diagnostics.md)

## 隐私设计

插件读取本地会话文件及可用的诊断计时数据，另建本地 SQLite 索引。它不会把历史记录上传至分析服务，也不会为统计发出模型请求。插件没有自己的遥测或云端数据库，无须额外账号、监测订阅、API Key 或 OAuth 授权。Codex 本身仍依其服务及数据政策运作。

项目末层名称、模型、活动时间、数量及可关联的标识符别名仍可能泄露信息。请保护索引，避免公开真实截图。[读取、保存与清理范围](PRIVACY.md)

## 安装

需要支持本地 Plugin 与 MCP Apps 的 Codex 桌面环境。安装具备内建 SQLite 和 Zstandard 的 [Node.js 24 以上版本](https://nodejs.org/en/download)，确认桌面程序可找到 `node`。插件本身不需要安装 npm 套件。

| 平台 | 支持范围 |
|---|---|
| Windows | 本地索引、两种计算方式及符合条件的 S7。公开 ZIP 与 stdio 于隔离环境验证，新构建的原生面板仍待真机确认。 |
| macOS | 采用相同 Node 架构，支持 S3、S6 和合格的分段恢复。S7 停用，原生面板仍待真机验证。 |

[平台支持表](docs/platform-support.md) · [自动化执行结果](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/actions/workflows/ci.yml)

**直接从 GitHub 安装**。先准备好 Git 与 [Codex CLI](https://developers.openai.com/codex/cli/)，在 PowerShell 或 macOS 终端执行一次。若已有 `local-usage-v1`，请先查看[更新说明](docs/upgrading.md)。

```sh
node --version
codex plugin marketplace add 1nfin1t-sa/Codex-Token-Used-Panel --ref v3.4.0
codex plugin add usage-local-v1@local-usage-v1
codex plugin list --marketplace local-usage-v1
```

**下载 ZIP 安装**。下载 [3.4.0 安装包](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/download/v3.4.0/codex-token-used-panel-3.4.0.zip) 及 [SHA256SUMS](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/download/v3.4.0/SHA256SUMS)。Windows 可用 `Get-FileHash .\codex-token-used-panel-3.4.0.zip` 核对，macOS 可在下载目录执行 `shasum -a 256 -c SHA256SUMS`。一致后[完整解压](docs/installation.md#release-zip)到专用固定目录，保留隐藏文件。打开同时含 `.agents`、`plugins` 和安装说明的目录，执行下列命令。两种来源择一即可。

```sh
codex plugin marketplace add .
codex plugin add usage-local-v1@local-usage-v1
```

## 打开与使用

1. 进入本地对话，在右侧 New tab 按 **＋ → Local Token Usage**。若入口未出现，请在工作告一段落后重新打开桌面程序。
2. 按右上角滑块图标进入 **Settings and help**，确认 **Panel 3.4.0 · Build 2** 及 **Speed engine 3.4.0**。首次建立索引可能需要一些时间。
3. 选择 **Date**、**Model** 和 **Project**。要查看全部数据，请选 **All dates**、**All models** 及 **All projects**。宿主缺少可靠对话信息时可手动选取项目。
4. 展开 **Turn history** 查看各次请求。轮次详情包含该轮次中落在日期或模型筛选范围外的请求，顶部摘要仍依筛选条件计算。

若面板一直连接，先执行 `node -p "typeof require('node:sqlite').DatabaseSync"`，预期输出 `function`。桌面程序的环境可能与终端不同。确认 Node 安装后重新打开，再试 **Reconnect**。[界面指南](docs/usage.md) · [故障排查与常见问题](docs/troubleshooting.md)

## Token 计算

| 指标 | 定义 |
|---|---|
| Input | 包含缓存输入。未缓存输入 = 输入 ? 缓存输入。 |
| Cache hit rate | 缓存输入 ÷ 输入 × 100%。输入为零时显示 N/A。 |
| Output | 包含推理输出。非推理输出 = 输出 ? 推理，可能含工具参数。 |
| Total | 预期为输入 + 输出。保留原始总量，若加总不符会警示。 |

两个子集合都只计一次。上方 API Playground 示例有 86,220 个输入 Token 和 4,888 个输出 Token，合计 91,108 个 Token。工具只能反映本地可取得的记录，无法据此判断账单或剩余订阅额度。[计算与去重方式](docs/token-accounting.md)

## 生成速度

**估算 tokens/s = 合格输出 Token 总数 ÷ 合格生成秒数**。输出已含记录中的推理。时间来自本地事件，可能受到串流缓冲影响，无法独立量出服务器解码速度或预测文字显示速度。

### Hybrid 与 Legacy S3

| 比较项目 | Hybrid（建议） | Legacy S3 |
|---|---|---|
| 适用情境 | 日常开发、多步骤任务 | 依相同 TTFT 定义比较首请求 |
| 首次请求 | 保留合格的 S3 | 从轮次开始加上首个 Token 等待时间，到输出终点 |
| 后续请求 | 具完整项目计时即可评估 | 不重复套用首请求的等待时间 |
| 工具生成 | 合格的 S3 或严格配对的 Windows S7 | 合格的第一笔工具呼叫能提供终点 |
| 覆盖率 | 可能纳入较多请求 | 通常较少 |

```text
Hybrid 每笔请求只选一种计时
S3 → S6 → Recovered S6 → S7 → Pending 或 N/A

合成示例 · Windows S7
[推理 1.5 秒]  空档 0.5 秒  [工具参数生成 2.5 秒]  工具执行 6 秒
    计入          排除              计入                排除
160 输出 Token ÷ 4 秒 = 40 t/s
```

S6 合并通过验证的推理与消息区间。Recovered S6 可在可信的上下文压缩边界前后，分段恢复合格请求。S7 仅适用于 Windows 完整配对的单一 `custom_tool_call`。增加样本可能让平均速度升高或降低。比较时请一起看覆盖率。[公式、安全条件与计算示例](docs/generation-speed.md#hybrid-vs-legacy-s3)

### 三种速度模式

**Generation speed calculation** 决定每笔请求采用的计时证据。**Speed mode** 决定筛选范围内哪些合格请求参与统计。

- **Latest request** 显示最近的合格样本。请留意样本时间及略过的新请求数。
- **Last 10 requests** 使用最多十笔合格样本。
- **Filtered average** 使用全部符合筛选条件的合格样本，不受历史分页影响。

两种平均均采总输出除以总时间。设置页列出请求与输出 Token 覆盖率。Pending 代表等待计时证据，N/A 表示目前没有合格的估算。缺少计时仍会保留用量。[样本选择与完整轮次条件](docs/generation-speed.md#speed-modes)

## 运作方式

Node stdio MCP Server 提供面板。按需启动的 Worker 增量索引本地及归档记录，排除重复事件与子代理继承数据，并核对计时证据。同一来源的面板共用索引。[数据来源](docs/data-sources.md) · [架构](docs/architecture.md) · [执行源代码](plugins/usage-local-v1/)

## 升级与卸载

切换版本前先关闭面板。固定标签不会自行切到新版。可依下列命令卸载旧插件及专用 Marketplace，再从新标签或新解压目录安装。只想停用时可在 Plugins 停用插件。[更新说明](docs/upgrading.md)

```sh
codex plugin remove usage-local-v1@local-usage-v1
codex plugin marketplace remove local-usage-v1
```

索引默认保留在 Windows 的 `%LOCALAPPDATA%\CodexUsageMonitor\data`，或 macOS 的 `~/Library/Application Support/CodexUsageMonitor/data`。自订来源会另行分开。若要清除，请先退出所有相关程序，并依[存储与清理说明](PRIVACY.md#storage-and-removal)只删除对应的监测工具数据目录。保留 Codex 原始会话及日志。

## 开发

在源代码目录使用 Node.js 24 以上版本。测试会在隔离目录建立合成数据。打包工具将安装 ZIP 及 SHA256SUMS 写入 `dist/`。

```sh
node --no-warnings --test "tests/synthetic/*.test.js"
node tools/package.js
```

[贡献与展示图生成方式](CONTRIBUTING.md) · [安全报告](SECURITY.md)

## 许可与致谢

采用 [MIT 授权](LICENSE)。以 falyx6851-byte 的 [codex-monitor](https://github.com/falyx6851-byte/codex-monitor) 为基础，由 [1nfin1t-sa](https://github.com/1nfin1t-sa) 进行后续修改。[第三方声明](THIRD_PARTY_NOTICES.md)
