# edaha.md FTP publisher

Publishes generated edaha.md site files to an FTP server.

```yaml
plugins:
  - "@lvl99dotcom/edaha-plugin-ftp"

publish:
  production:
    ftp:
      plugin: "@lvl99dotcom/edaha-plugin-ftp"
      serverUrl: "ftp.example.com"
      port: 21
      username: "deploy"
      password:
        env: "EDAHA_PLUGIN_FTP_PASSWORD"
      path: "/srv/www"
      concurrentUploads: 5
```

The publisher runs through the edaha.md CLI or editor backend. FTP does not encrypt credentials or content; prefer SFTP whenever the server supports it.

`concurrentUploads` sets the maximum simultaneous FTP connections. It must be a positive integer and defaults to `5`; set it to `1` for sequential uploads. The server must allow the configured number of connections.
