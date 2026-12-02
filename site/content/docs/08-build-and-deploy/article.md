<!--yaml
status: published
date: 2026-11-15T18:36:00.000Z
author: false
-->

# Build & deploy

`edaha build` turns your articles into a folder of plain HTML, RSS and static files. Deploying is uploading that folder to any host that serves static files.

<!-- readmore -->

## Building

Run the build from your project's folder:

```sh
npx edaha build --site-url https://example.com
```

It finds your [config file](/docs/03-configuration/#where-it-is-found), renders every published and unlisted article, list and feed, and copies your static files and the theme's. You get a summary when it's done:

```
Built 12 articles (48 files) into /my-project/build
```

Problems that would make a broken website stop the build with an error naming the file, e.g. an article without a date. Problems the website can live with are warnings, e.g. an embed that couldn't be rendered.

To find mistakes in your templates before building, e.g. in CI, run `npx edaha check`: it lists each problem by file and line, and exits with an error when there are any. `npx edaha check --render` also renders every page, without writing anything, to find errors that only show then (see [Checking templates](/docs/05-templating/#checking-templates)).

To add it to your project's scripts, in `package.json`:

```json
{
  "scripts": {
    "build:site": "edaha build"
  }
}
```

### Building into another folder

To look at the website before publishing it, build it into another folder with `--output-dir`, e.g. a temporary one:

```sh
npx edaha build --output-dir /tmp/my-site-preview
```

The folder can be anywhere apart from your articles, templates, static files and shared files folders, and not your site folder or a folder it's in, as it is emptied first. Your `outputDir` is left as it is, nothing is copied into `publishDir`, and shared files hosted elsewhere (`files.url`) aren't written.

### Settings that affect the build

| Setting      | What it does                                                           |
| ------------ | ---------------------------------------------------------------------- |
| `outputDir`  | Where the website is built. Emptied on every build. Default: `build`.  |
| `siteUrl`    | The website's address, for RSS feed links.                             |
| `publishDir` | Another folder the website is copied into, e.g. an app's build folder. |
| `path`       | A URL path every article type's URLs start with.                       |
| `types`      | What is built for each article type.                                   |

The website's address can also come from the `SITE_URL` environment variable or the `--site-url` option, which take the place of `siteUrl`. That's handy when the same site is built for a staging and a live address:

```sh
SITE_URL=https://staging.example.com npx edaha build
```

The `edaha` commands automatically load variables from a `.env` file in the site folder (or beside the config file when you use `--config`). Values already set in the shell take precedence. For example, put this in `.env` to set the address without adding it to the command:

```dotenv
SITE_URL=https://staging.example.com
```

### Checking it locally

The build folder is a complete website. Serve it with any static file server and open it in your browser:

```sh
npx serve build
```

## Deploying

Upload the contents of the build folder to your host's web root. That's all: there is no server or database to set up.

- **Any web host:** copy the files with your host's file manager, FTP, `rsync` or `scp`.
- **Static hosting services** (GitHub Pages, Netlify, Cloudflare Pages, Vercel and others): set the build command to `npx edaha build` and the folder to publish to your `outputDir`.
- **Next to another app:** set `publishDir` to the app's build folder, so the website is deployed with it. Use `reservedPaths` to keep articles off the app's routes.

edaha.md's URLs start at the website's root (e.g. `/site.css`, `/news/`), so publish the website at the root of its domain or sub-domain.

## Publishing with plugins

Install a publisher package, add it to `plugins`, and configure named targets under `publish`:

```sh
edaha publish
edaha publish --type page
edaha publish --article "page/home"
edaha publish --output production
edaha publish --output "production.sftp"
```

Publisher plugins run in the Node.js process. FTP sends credentials and content without encryption and should only be used on a trusted network. For SFTP, configure a verified `hostKeyFingerprint` as described in [Configuration](/docs/03-configuration/#publish); without it, the server is not authenticated.

FTP and SFTP publishers upload up to five files at a time by default, using separate connections. Set `concurrentUploads` on a target to change the maximum number of connections. It must be a positive integer; use `1` for sequential uploads. The server must allow the configured number of connections.

Publisher plugins can opt into parallel build and save items with `publish.concurrency`, either as a number or a function of the run context. The `beforeAll` hook receives the worker count as its third argument, and the item hook receives a zero-based worker index, which can identify resources reserved for that worker. Other publishers and delete runs remain sequential; cleanup waits for active items to finish.

Publishers that stage files until their final hook can set `publish.deferItemCompletion` to report successful items in the editor only after that hook succeeds.

A publisher option can name its default environment variable with `$edahaField.env`. An explicitly configured value or `env` reference takes precedence; when the variable is absent, the option's default is used if present. Options marked `$edahaField.sensitive` may only be supplied through environment variables, and cannot have literal defaults. Publisher credentials remain on the backend, but publisher plugins control their own file and network operations.

For GitHub Pages branch deployment, install `@lvl99dotcom/edaha-plugin-github-pages` and configure the repository, branch and token:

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

The plugin clones the deployment branch, replaces full-build output or updates save/delete paths, adds `.nojekyll`, optionally writes `CNAME`, and pushes only if the branch changed.

For a [fine-grained personal access token](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens), choose the repository's owner as the resource owner, select the target repository, and grant **Repository permissions > Contents: Read and write**. **Metadata** read access is automatic; a Pages permission is not required for the Git push. A classic token needs `public_repo` for a public repository or `repo` for a private repository, with broader access than a fine-grained token. If the push changes `.github/workflows` files, it also needs **Workflows: Read and write** or the classic `workflow` scope.

The token owner must have write access and be allowed to push to the deployment branch. An organization may require token approval or, for classic tokens, SSO authorization. If a push returns 403, check the token's repository selection, permissions and expiration, account access, organization policies, and branch rules. Keep the token in the site's `.env` file, not source control; shell variables take precedence over `.env`, and a running editor must be restarted after changes.

### Example: GitHub Pages

This GitHub Actions workflow builds the website and publishes it to GitHub Pages on every push to `main`. Save it as `.github/workflows/pages.yml`, and choose "GitHub Actions" as the source in your repository's Pages settings:

```yaml
name: Publish website

on:
  push:
    branches: [main]

permissions:
  contents: read
  pages: write
  id-token: write

jobs:
  publish:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deploy.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci
      - run: npx edaha build
      - uses: actions/upload-pages-artifact@v3
        with:
          path: build
      - id: deploy
        uses: actions/deploy-pages@v4
```

A repository's Pages website is served from `https://<user>.github.io/<repository>/`, which isn't the root of the domain. Use a custom domain for it, or publish from your `<user>.github.io` repository, so that edaha.md's URLs work.
