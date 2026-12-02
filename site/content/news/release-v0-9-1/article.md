<!--yaml
status: published
date: 2026-12-02T01:19:00.000Z
author: false
-->

# Release v0.9.1

**edaha.md** v0.9.1 lets applications exclude selected files from builds and publishing.

## Added

- `buildSite` takes an `excludeFile` predicate to omit files from asset copies and publishing.
- `startEditor` and `createEditorServer` apply `excludeFile` to editor-triggered builds and publishing.
- The [API docs](/docs/10-api/#excluding-files) explain the predicate's scope and limitations.
