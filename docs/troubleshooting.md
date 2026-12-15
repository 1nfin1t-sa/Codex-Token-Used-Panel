# Troubleshooting and FAQ

[Install](installation.md) · [Panel guide](usage.md) · [Privacy](../PRIVACY.md)

| Symptom | Check |
|---|---|
| Marketplace cannot be found | Register the folder containing `.agents/plugins/marketplace.json`. Verify hidden files survived extraction. Check `codex plugin marketplace list` privately. |
| CLI does not recognize a command | Check `codex plugin --help` and `codex plugin marketplace add --help`. Use a current compatible CLI. A ZIP avoids the Git dependency. |
| Installed but missing from ＋ | Verify the same local OS user and Codex home, an enabled plugin, a supported local chat and host policy. Fully reopen the desktop app after finishing work. |
| Connecting or paused | Check Node and SQLite from [installation](installation.md). A shell version manager may leave the GUI without Node. Reopen the tab and select **Reconnect** if available. |
| Empty results | Try All dates, All projects and All models. Check for saved history on this device. An empty home has no records to count. |
| Wrong project | The session's initial folder can differ from a later working directory. If no unique host match exists, select manually. |
| Delayed or incomplete index | Check **Last checked**, local access, available disk space and the read-error count. Restore access to moved sources. Avoid editing raw logs or deleting the index as a first step. |
| An older writer is connected | Close other usage panels and reopen the desktop app when convenient. Avoid concurrent versions. |
| Counts increase but speed stays fixed | Wait for turn completion. Check skipped reasons and the latest eligible timestamp. A missing or unsupported clock can remain N/A indefinitely. |
| Different speeds for identical filters | Inspect sample counts, coverage and calculation. Full-turn and message rates have separate timing rules. |
| Unable to read diagnostic timing | S3 and S6 may still work. No need to enable extra logging, edit official databases or share log files. |

### Does this measure my bill or quota?

No. Local observations may be partial, missing or duplicated at the source. Billing, plan limits, cross-device totals and remaining allowances are outside this tool.

### Can I use the HTML file by itself?

The panel needs the parent's MCP Apps bridge. The server embeds the UI and delivers it over stdio. There is no dashboard URL.

### Can I share a screenshot?

Use synthetic examples. The dashboard can reveal project labels, dates, identifiers, model choices and usage. Follow [safe reporting](../SECURITY.md).

## Totals changed after an upgrade

Compare the same dates, model and project. A compressed archive can add previously inaccessible requests. Reconciliation can suppress mirrors or recover qualified reviews. A global warning may come from another selection. Review [source compatibility](compatibility.md), [diagnostic codes](diagnostics.md) and [reconciliation](usage-reconciliation.md) before deciding whether the difference is unexpected. A first scan or pending rule check can take time. Avoid deleting the index to clear a warning.
