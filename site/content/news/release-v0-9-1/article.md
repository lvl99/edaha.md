<!--yaml
status: published
date: 2026-12-02T01:19:00.000Z
author: false
-->

# Release v0.9.1

**edaha.md** v0.9.1 adds publishing through FTP, SFTP and GitHub Pages from the CLI or editor, as well as letting applications exclude selected files from builds and publishing.

## Fixed

- Environment-backed editor fields are read-only and are not saved to article files.
- Builds reject sensitive metadata and embed fields, and saving an article removes their existing values.

## Added

- Publisher plugins send websites to FTP, SFTP and GitHub Pages through the backend.
- `edaha publish` builds and publishes a site, with filters for article types, articles and outputs.
- The editor can save and publish an article, choose publisher services, and show progress and a detailed log.
- FTP and SFTP upload files concurrently, with a configurable connection limit that defaults to five.
- Sensitive publisher options must use environment variables instead of literal values or defaults.
- Commands and the development editor load `.env` without overriding shell variables.
- Article templates can use embed data, and plugins can declare capabilities in `edahaplugin.yml`.
- The docs explain [publisher configuration](/docs/03-configuration/#publish), [publishing](/docs/08-build-and-deploy/#publishing-with-plugins), and [editor publishing](/docs/09-wysiwyg-editor/#saving-resetting-and-deleting).
- `buildSite` takes an `excludeFile` predicate to omit files from asset copies and publishing. (v0.9.1)
- `startEditor` and `createEditorServer` apply `excludeFile` to editor-triggered builds and publishing. (v0.9.1)
- The [API docs](/docs/10-api/#excluding-files) explain the predicate's scope and limitations. (v0.9.1)

## Changed

- Save and Save & Publish share one editor control, and Reset and Delete no longer have ellipses.
