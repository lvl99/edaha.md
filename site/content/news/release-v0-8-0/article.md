<!--yaml
status: published
date: 2026-11-28T20:00:00.000Z
author: false
-->

# Release v0.8.0

**edaha.md** v0.8.0 adds Markdown and safe HTML to settings fields, conditions within lists, and new file browser operations.

## Fixed

- Required fields hidden inside lists no longer produce validation errors, and visible errors stay with the right items.
- Shared file destinations reject backslashes, null bytes and symlinked folders.

## Added

- Settings field labels, descriptions and info support Markdown and safe HTML, with unsafe markup removed.
- Conditions and defaults work inside lists, and `#root.` paths refer to top-level metadata or embed options.
- The file browser can rename files and move them into shared subfolders, updating their references.
- Multi-file uploads can skip all conflicts or overwrite them after confirmation.
- The docs explain [field markup](https://edaha.md/docs/03-configuration/#metadata), [conditions](https://edaha.md/docs/03-configuration/#default-values-and-conditions) and [file browser operations](https://edaha.md/docs/09-wysiwyg-editor/#managing-files).

## Changed

- Nested conditions use paths relative to their containing object, or the item itself for an item's condition; use `#root.` for top-level values.
- The file browser stacks file rows on narrow screens.
