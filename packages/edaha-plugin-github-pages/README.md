# edaha.md GitHub Pages publisher

Publishes a generated edaha.md site to an explicitly configured GitHub repository branch using Git branch deployment.

```yaml
plugins:
  - "@lvl99dotcom/edaha-plugin-github-pages"

publish:
  production:
    github:
      plugin: "@lvl99dotcom/edaha-plugin-github-pages"
      repository: "owner/repository"
      branch: "gh-pages"
      token:
        env: "EDAHA_PLUGIN_GITHUB_PAGES_TOKEN"
      cname: "www.example.com"
      noJekyll: true
```

The repository may be an `owner/repository` name or HTTPS Git URL. The token is resolved only by the Node.js CLI/editor backend.

## Token permissions

For a [fine-grained personal access token](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens), select the repository's owner as the resource owner, select the target repository, and set **Repository permissions > Contents** to **Read and write**. GitHub grants **Metadata** read access automatically. A Pages permission is not required for the Git push.

If a classic token is needed, use `public_repo` for a public repository or `repo` for a private repository. These scopes grant broader access than a fine-grained token. If the push changes files under `.github/workflows`, it also needs **Workflows: Read and write** on a fine-grained token or the `workflow` scope on a classic token.

The token's owner must have write access to the repository, and branch protection or rulesets must permit the push. Organization repositories may require token approval; classic tokens may also require SSO authorization.

Store the token in the site's `.env` file as `EDAHA_PLUGIN_GITHUB_PAGES_TOKEN`, and keep that file out of source control. Shell environment variables take precedence over `.env`; restart an already running editor after changing it. If a push returns 403, check the selected repository, token permissions and expiration, account access, organization policies, and branch rules.

Branch deployment:

- The target branch is cloned into a temporary directory.
- Full builds replace the target branch's generated files.
- Save and delete runs update related deployed paths.
- `.nojekyll` is added by default.
- `cname` writes a root `CNAME` file.
- If the target branch does not exist, an orphan branch is created and pushed when there are deployment changes.
- Nothing is pushed when the deployed tree has not changed.

DNS and the repository's GitHub Pages custom-domain setting must be configured separately; `cname` only writes the `CNAME` file.
