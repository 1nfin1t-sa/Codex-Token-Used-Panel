# Maintaining a release

Publishing is an explicit maintainer operation. CI has read-only repository permissions and never publishes tags or assets.

## Select the revision

1. Inventory stable semantic versions separately from build numbers. Compare accepted source, delivery digests, manifests, UI, tests and deployment evidence with published releases, drafts and tag targets. Exclude incomplete work. A higher version string alone is insufficient.
2. Pin one verified source tree and record the repository identity, remote, starting branch, tag pointers, releases, assets and backup. Work in isolation. Recheck the remote before writing. Preserve published tags and history. For a changed published runtime use a new version.
3. Restore each earlier supported snapshot independently. Use a separate history for versions preceding the public root. Document gaps in the [changelog](../CHANGELOG.md) without creating an unrelated tag. Keep archival sources out of the current distribution.

## Build and review

The [plugin package](../plugins/usage-local-v1/package.json) supplies the distribution version and build. Match the manifests, HTML, bridge, worker and displayed speed engine. Parser, cursor and schema revisions have their own compatibility rules. Update the explicit [file list](../tools/package.js) for every added module. Check literal imports, worker entry points and embedded resources.

```sh
node --no-warnings --test "tests/synthetic/*.test.js"
node tools/package.js
node -p "require('./tools/package').filename"
```

Repeat from a clean checkout. Compare the ZIP bytes and SHA256SUMS. Exercise the extracted package in a temporary home with fictional data, then review offline UI tests in [Contributing](../CONTRIBUTING.md). Check all three READMEs, release links, upgrade steps and notices.

Audit every new commit, tag tree, reachable blob, document, issue template, fixture, image, metadata field, release note, archive entry and workflow for personal data and unsafe behavior. Check the actual Windows and macOS workflow jobs for the final commit. Native desktop checks are separate.

## Publish and resume

For each missing version, in semantic order, match its exact commit, create a new tag and prepare an English draft. Stop on any target or asset conflict. Reuse only a verified matching draft. Keep historical releases off Latest and use GitHub source archives. For the newest version attach the reproducible install ZIP and SHA256SUMS and set Latest explicitly.

After any interruption, read remote state again. Skip verified releases and matching assets. Resume only missing steps. Never force-push, retarget a tag, replace a published binary or silently downgrade. Download both source formats and compare their contents with the corresponding tree. Download the public installer, verify its digest, extract and test in isolation. Record results privately and preserve unresolved limitations.
