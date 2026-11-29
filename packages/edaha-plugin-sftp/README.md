# edaha.md SFTP publisher

Publishes generated edaha.md site files to an SFTP server.

```yaml
plugins:
  - "@lvl99dotcom/edaha-plugin-sftp"

publish:
  production:
    sftp:
      plugin: "SFTP"
      serverUrl: "sftp.example.com"
      port: 22
      username: "deploy"
      password:
        env: "EDAHA_SFTP_PASSWORD"
      path: "/srv/www"
```

The publisher runs through the edaha.md CLI or editor backend. Credentials are resolved server-side and are not sent to the browser.
