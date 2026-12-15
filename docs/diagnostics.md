# Diagnostic codes

A code appears in brackets in the banner. **View details** opens Settings and help with all active notices. **Check again** asks the worker to retry when available. A source warning may coexist with valid prior values. A timing-only warning does not invalidate token counts.

| Diagnostic code | Displayed message | Cause | Affected data | Recovery action | When to report an issue |
|---|---|---|---|---|---|
| blocked | New usage format is unsupported | Repeated structural or required-field failures | New usage in affected files | Keep originals and check for a parser update | A recognizable event fails consistently |
| source | Showing previously indexed usage | Missing, unreadable, truncated or conflicting copies | Current totals and history | Restore read access, let replacements finish, retry | A stable readable source still fails |
| format | Usage format may have changed | Unrecognized event or required fields | Some usage | Review the compatibility scope and update | A new event shape recurs |
| record | Some usage records could not be read | Invalid, partial or inconsistent values | Affected counters and derived rates | Check the issue details and wait for complete data | Consistent input is rejected |
| silent | Usage updates may be incomplete | Completed activity lacks matching usage | Unknown token counts | Wait through indexing, check the period and retry | Multiple completed activities stay unmatched |
| unknown | Some sources need review | Unfamiliar filename or exceeded review window | Coverage | Check supported source formats and let indexing settle | Supported data is consistently missed |
| timing | Generation speed data is limited | Missing or incompatible clocks or logs | Speed estimates | Check method and eligible samples | A supported clock consistently fails |
| recovering | Checking historical usage | Pending source work | Earlier totals and samples | Allow the scan to finish | Progress stalls on stable sources |
| identity | Conflicting usage evidence | The same identity has incompatible evidence | Global request reconciliation | Wait for the primary record, preserve both sources | A consistent synthetic request conflicts |
| accounting | Some usage needs review | Ambiguous request or insufficient proof | Global reconciliation | Review the accounting status and source scope | A verified envelope stays unresolved |
| build | An earlier connection is active | Panel, bridge or worker mismatch, or unavailable compatibility state | Current connection | Close old panels and reopen Codex when convenient | A clean matching installation still differs |
| stale | Showing previously indexed usage | Last check is over 8.5 seconds old | Freshness | Refresh and check local worker availability | Reconnect repeatedly returns old data |

**Connecting**, **Updating the local index** and **Connection paused** are connection states. If the panel cannot reach the worker, check Node.js and the enabled plugin, then use **Reconnect**. See [troubleshooting](troubleshooting.md).

For a [safe report](../SECURITY.md) include the code, app and plugin versions, OS family, Node major version, filters and a fictional reproduction. Omit real identifiers, paths, counts, screenshots, databases, conversation text and raw logs.
