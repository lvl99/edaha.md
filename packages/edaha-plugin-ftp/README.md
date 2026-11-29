# edaha.md FTP publisher

Publishes generated edaha.md site files to an FTP server.

```yaml
plugins:
  - "@lvl99dotcom/edaha-plugin-ftp"

publish:
  production:
    ftp:
      plugin: "FTP"
      serverUrl: "ftp.example.com"
      port: 21
      username: "deploy"
      password:
        env: "EDAHA_FTP_PASSWORD"
      path: "/srv/www"
```

The publisher runs through the edaha.md CLI or editor backend. FTP does not encrypt credentials or content; prefer SFTP whenever the server supports it.
