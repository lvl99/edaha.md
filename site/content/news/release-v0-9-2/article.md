<!--yaml
status: published
date: 2026-12-03T00:00:00.000Z
author: false
-->

# Release v0.9.2

**edaha.md** v0.9.2 adds application-supplied fallback publishers and editor publishing policies. The SFTP plugin can now verify configured SSH host-key fingerprints.

## Added

- Applications can supply fallback publisher plugins when a site does not have the publisher package installed.
- The editor retains fallback publishers, exposes publishing capabilities, and lets applications reject selected publishers before they run.
- SFTP publishing can verify configured OpenSSH SHA256 host-key fingerprints on every connection.
- The docs cover [fallback publishers and editor publishing policies](/docs/10-api/#fallback-publishers) and [SFTP host-key verification](/docs/03-configuration/#publish).
