# Upgrade an existing installation

[Install and verify](installation.md) · [Release history](../CHANGELOG.md) · [Local storage](../PRIVACY.md#storage-and-removal)

The repository is now **Codex-Token-Used-Panel**. The catalog remains `local-usage-v1`, the plugin remains `usage-local-v1` and the tab is still **Local Token Usage**. A pinned older marketplace will keep resolving its old tag until you change it.

1. Finish work and close usage tabs. Check `codex plugin marketplace list` and `codex plugin list --marketplace local-usage-v1`. Keep the output private. Record the prior tag or verified ZIP. Back up monitor data privately with all writers closed if you need rollback.
2. If this catalog belongs only to this plugin, use the following commands to switch releases. Leave unrelated or managed marketplaces alone.

```sh
codex plugin remove usage-local-v1@local-usage-v1
codex plugin marketplace remove local-usage-v1
codex plugin marketplace add 1nfin1t-sa/Codex-Token-Used-Panel --ref v3.4.0
codex plugin add usage-local-v1@local-usage-v1
codex plugin list --marketplace local-usage-v1
```

3. For a local ZIP, replace the marketplace add step with the path to a **fresh, verified extraction** using [these instructions](installation.md#release-zip). Keep hidden files. Leave the separate monitor index in place. Do not merge two plugin folders or copy one release over another.
4. Reopen Codex when convenient. Open **＋ → Local Token Usage**. Confirm the version and build under Settings and help, then check data integrity. Allow time for compressed files, historical timing and request reconciliation. Changes can move totals in either direction.

To roll back, close all writers, remove only the current installation and repeat the verified previous installation. Use a matching private backup or a separate fresh index when schema compatibility is uncertain. Never delete original Codex sessions or logs. Avoid concurrent writers from different releases.

For a legacy Windows service, use its original removal procedure first. Historical 2.x source snapshots are for inspection. A clean current installation uses Node.js and needs no service migration scripts. See [disable and removal](installation.md#disable-or-remove) for disabling without removing the index.
