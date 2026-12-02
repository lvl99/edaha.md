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
      hostKeyFingerprint: "SHA256:REPLACE_WITH_VERIFIED_SERVER_FINGERPRINT"
      password:
        env: "EDAHA_SFTP_PASSWORD"
      path: "/srv/www"
      concurrentUploads: 5
```

The publisher runs through the edaha.md CLI or editor backend. Credentials are resolved server-side and are not sent to the browser.

Set `hostKeyFingerprint` to the server's OpenSSH SHA256 fingerprint, obtained and verified through a trusted channel. For example, an administrator can use `ssh-keygen -lf /path/to/ssh_host_ed25519_key.pub -E sha256` on the server and provide the fingerprint securely. The publisher checks the host key on every connection and rejects mismatches before authenticating. Invalid fingerprints fail before connecting.

For compatibility, omitting the fingerprint does **not** verify the server and can expose credentials to an impostor. Applications that require verification must reject missing fingerprints and publishers without the `hostKeyFingerprintSupported === true` property at publish time; package names alone do not prove a site-installed plugin supports it.

`concurrentUploads` sets the maximum simultaneous SFTP connections. It must be a positive integer and defaults to `5`; set it to `1` for sequential uploads. The server must allow the configured number of connections.
