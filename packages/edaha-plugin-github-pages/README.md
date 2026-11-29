# edaha.md GitHub Pages publisher

Publishes a generated edaha.md site to an explicitly configured GitHub repository branch using Git branch deployment.

```yaml
plugins:
  - "@lvl99dotcom/edaha-plugin-github-pages"

publish:
  production:
    github:
      plugin: "GitHub Pages"
      repository: "owner/repository"
      branch: "gh-pages"
      token:
        env: "EDAHA_PLUGIN_GITHUB_PAGES_TOKEN"
      cname: "www.example.com"
      noJekyll: true
```

The repository may be an `owner/repository` name or HTTPS Git URL. The token needs write access to repository contents and is resolved only by the Node.js CLI/editor backend.

Branch deployment:

- The target branch is cloned into a temporary directory.
- Full builds replace the target branch's generated files.
- Save and delete runs update related deployed paths.
- `.nojekyll` is added by default.
- `cname` writes a root `CNAME` file.
- Empty runs create and push an orphan deployment branch.
- Nothing is pushed when the deployed tree has not changed.

DNS and the repository's GitHub Pages custom-domain setting must be configured separately; `cname` only writes the `CNAME` file.
