# edaha.md SFTP publisher

Publishes generated edaha.md site files to an SFTP server.

```yaml
plugins:
  - "@lvl99dotcom/edaha-plugin-sftp"

publish:
  production:
    sftp:
      plugin: "@lvl99dotcom/edaha-plugin-sftp"
      serverUrl: "sftp.example.com"
      port: 22
      username: "deploy"
      password:
        env: "EDAHA_SFTP_PASSWORD"
      path: "/srv/www"
      concurrentUploads: 5
```

The publisher runs through the edaha.md CLI or editor backend. Credentials are resolved server-side and are not sent to the browser.

`concurrentUploads` sets the maximum simultaneous SFTP connections. It must be a positive integer and defaults to `5`; set it to `1` for sequential uploads. The server must allow the configured number of connections.
