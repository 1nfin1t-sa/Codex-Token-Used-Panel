# Reading the panel

[Installation](installation.md) · [Token accounting](token-accounting.md) · [Estimated speed](generation-speed.md) · [中文](../README.zh-TW.md)

Open a local conversation, then choose **＋ → Local Token Usage** in the right tab bar. No prompt is needed. The visible panel checks for updates automatically. Use the circular arrow to refresh or the sliders to open **Settings and help**.

## A useful first comparison

1. Set **Date** to **Last 7 days**, **Model** to **All models** and **Project** to **All projects**. Check the timestamp at the bottom and wait for indexing to finish.
2. Pick one project and then a model. Compare **Cached input** with **Uncached input** to see how much of the recorded input was reused. **Reasoning** is a count only.
3. Pick **Filtered average**. Open settings and read eligible requests, output coverage and the skipped reasons. Switch between **Hybrid (Recommended)** and **Legacy S3** while keeping filters fixed.
4. Expand **Turn history**, choose a turn, then a request. Check the recorded total, timing source and decision. A turn may include several model calls even when you sent one message.

![Filtered, expanded turn with two requests using invented data](images/history.png)

## Scope and preferences

| Control | Behavior |
|---|---|
| Date | Today and the last seven local calendar days include today. Custom includes both selected dates. All dates also includes undated events. |
| Model | Uses the recorded label or available turn context. All models includes unknowns. |
| Project | Initial directory from the session header. Duplicate folder names get a short suffix. Ambiguous or absent mappings appear under All projects. |
| Appearance | Follow Codex, Light or Dark. Automatic mode can fall back to the system theme. |
| Speed mode | Latest request on every new panel. Last 10 requests and Filtered average weight by generation time. |

A valid host thread and a unique local mapping can select a project on open. A manual selection stays in this panel. Different panels for the same OS user and source home share one index. They may show different filters. Appearance, calculation and the date preset are saved when local browser storage is available. Custom date endpoints, model, project, expanded rows and speed mode are not restored.

## Read history in context

The compact dashboard omits history rows. Opening history fetches up to 12 groups per page. A selected turn includes **every request in that turn**, even outside the date or model filter, with up to 30 requests per detail page. The summary above stays filtered. A request without a reliable turn is shown separately. Press Escape outside a selector or field to collapse an expanded turn.

A newer record may have no end event yet. **Latest request** can still show a previous sample, including one from a different conversation or subagent. Check **Sample** and **newer skipped**. **Timing evidence · Unavailable** can coexist with valid S3 or S6 estimates because only the additional diagnostic pairing needs those logs.

All images are browser previews of the shipped resource with a synthetic dataset. Host typography, styling and controls can differ.

## Investigate a warning

Choose **View details** to read all [diagnostic codes](diagnostics.md), source status, the affected scope, global accounting status and timing evidence. Check **Last checked** before comparing numbers. Allow active recovery to finish. Use **Check again** when available. An empty uncertain result can show N/A. An empty healthy filter can show zero.
