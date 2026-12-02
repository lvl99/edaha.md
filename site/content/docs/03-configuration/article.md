<!--yaml
status: published
date: 2026-11-15T18:36:00.000Z
author: false
-->

# Configuration

A config file tells edaha.md about your website, where its files are, and what to build for each type of article.

<!-- readmore -->

<!-- embed:toc -->
<!--yaml
level1: number
level2: number-depth
level3: number-depth
level4: alpha
level5: number-roman
level6: circle
-->

## Contents

<!-- /embed:toc -->

You can use it to structure, build and edit your site in a way that fits you and your project. Only the website's `name` and `description` are required; everything else has a default.

A typical project looks like this:

```
<project>/
  package.json
  edahaconfig.yml       # The config file
  articles/             # Articles, in a folder per article type
    news/
      example-article/  # An article: the folder name is its slug
        article.md
  templates/            # Optional; your own templates (templatesDir)
  static/               # Optional; your own static files (staticDir)
  build/                # The generated website
```

## The config file

### File names and formats

The config file can be written in YAML, JSON or JavaScript. edaha.md looks for these names, in this order:

1. `.edahaconfigrc`
2. `.edahaconfig`
3. `edahaconfigrc`
4. `edahaconfig`
5. `edaha.config`

Each name can end in `.yml`, `.yaml`, `.json`, `.js`, `.cjs` or `.mjs` (tried in that order). If a folder has more than one config file, the first one is used and you get a warning.

The same settings in each format:

```yaml
# edahaconfig.yml
name: My Site
description: News and notes.
```

```json
{
  "name": "My Site",
  "description": "News and notes."
}
```

```js
// edaha.config.mjs (or .js in a package with "type": "module")
export default {
  name: "My Site",
  description: "News and notes.",
};
```

```js
// edaha.config.cjs (or .js in a CommonJS package)
module.exports = {
  name: "My Site",
  description: "News and notes.",
};
```

A JavaScript config file exports a plain object. It is the only format that can give [embed plugins](#plugins) themselves, rather than their package names.

### Where it is found

`edaha build`, `edaha check` and `edaha editor` look for the config file:

1. in the folder given with `--dir` (default: the folder you run the command in);
2. then in the folder of the nearest `package.json`, looking up from there.

You can also name the file yourself with `-c` or `--config`:

```sh
edaha build --config config/edaha.config.json
```

If no config file is found, the command stops with an error that lists the names it looked for.

The folder that holds the config file is the **site folder**. Every folder in the config file (`articlesDir`, `templatesDir`, `staticDir`, `theme`, `outputDir`, `publishDir`) is relative to it.

## Settings

| Setting          | Required | Description                                                                             |
| ---------------- | -------- | --------------------------------------------------------------------------------------- |
| `name`           | Yes      | The website's name.                                                                     |
| `description`    | Yes      | The website's description.                                                              |
| `path`           | No       | A URL path that every article type's URLs start with.                                   |
| `articlesDir`    | No       | The folder that holds the articles.                                                     |
| `templatesDir`   | No       | The folder that holds your own templates.                                               |
| `staticDir`      | No       | The folder that holds your own static files.                                            |
| `theme`          | No       | The theme your templates and static files override: a folder or a package.              |
| `outputDir`      | No       | The folder the website is built into.                                                   |
| `publishDir`     | No       | A folder outside the site folder that the built website is copied into.                 |
| `publish`        | No       | Publisher outputs and targets, grouped by an output key and target key.                 |
| `siteUrl`        | No       | The website's absolute URL, for links in RSS feeds.                                     |
| `reservedPaths`  | No       | Paths at the website's root that articles and article types can't use.                  |
| `files`          | No       | The shared files folder: files any article can use, and where new uploads go.           |
| `types`          | No       | Settings for each article type: URL path, labels and what is built.                     |
| `plugins`        | No       | Embed plugins: their package names, or (JavaScript config only) the plugins themselves. |
| `metadata`       | No       | Custom settings for articles, with how the editor shows them.                           |
| `metadataGroups` | No       | Groups of settings in the editor, besides the built-in ones.                            |
| `author`         | No       | The author of articles that don't name one.                                             |

Unknown settings stop the build, so a typo doesn't go unnoticed.

### `name`

The website's name, shown in page titles, the header and footer, and RSS feeds. It is also the author of articles that don't name one, unless `author` is set.

```yaml
name: My Site
```

### `description`

The website's description, used in the pages' `<meta name="description">` when a page has nothing more specific, and in RSS feeds.

```yaml
description: News and notes.
```

### `siteUrl`

The website's absolute URL. RSS feeds need it, because their links must be absolute. The `SITE_URL` environment variable and the `--site-url` option of `edaha build` take its place when they are set.

If the website lives in a sub-folder of its domain, e.g. a GitHub Pages project site at `https://example.github.io/my-site`, every URL in its pages starts with that path (`/my-site/`), which templates get as `site.baseUrl`. The built files stay at the same places in the output folder, so publish its contents to that sub-folder.

- **Accepted values:** an `http://` or `https://` URL.
- **Default:** `http://localhost`, with a warning.

```yaml
siteUrl: https://example.com
```

### `path`

A URL path that every article type's URLs start with. Use it when the website lives in a sub-folder of another website.

- **Accepted values:** lowercase kebab-case, e.g. `blog`, or `""` for the website's root.
- **Default:** `""`

```yaml
path: blog # news articles are at /blog/news/<slug>/
```

### `articlesDir`

The folder that holds the articles, relative to the site folder. Each folder inside it is an [article type](#types).

- **Accepted values:** a folder inside the site folder. It can't be the site folder itself, and must be apart from the templates and static files folders.
- **Default:** `articles`

```yaml
articlesDir: content
```

### `templatesDir`

The folder that holds your own [templates](/docs/05-templating/), relative to the site folder. Templates in it are used over the default theme's, one file at a time.

- **Accepted values:** a folder inside the site folder, apart from the articles and static files folders.
- **Default:** `templates`

```yaml
templatesDir: site/templates
```

### `staticDir`

The folder that holds your own static files: stylesheets, fonts, images and anything else copied to the website's root as it is. Its files are used over the default theme's, e.g. a `site.css` replaces the theme's stylesheet.

- **Accepted values:** a folder inside the site folder, apart from the articles and templates folders.
- **Default:** `static`

```yaml
staticDir: site/static
```

A whole site can live in one folder of a bigger project, with the config file at the project's root:

```yaml
articlesDir: site/content
templatesDir: site/templates
staticDir: site/static
outputDir: site/build
```

### `outputDir`

The folder the website is built into, relative to the site folder. It is **emptied on every build**, so keep nothing else in it.

- **Accepted values:** a folder inside the site folder, apart from the articles, templates, static files and shared files folders.
- **Default:** `build`

To build somewhere else once, e.g. to look at the website before publishing it, use `edaha build --output-dir <folder>` (see [Build & deploy](/docs/08-build-and-deploy/#building-into-another-folder)).

```yaml
outputDir: build
```

### `publishDir`

A folder that the built website is copied into after every build, e.g. the build folder of another app that serves the website.

- **Accepted values:** any folder outside the site folder, relative to it.
- **Default:** none

Before copying, the files that the previous build published there are removed. The build stops if one of its files is already there, so it never overwrites another app's files.

```yaml
publishDir: ../app/dist
```

### `publish`

Publisher plugin targets for sending a generated website to FTP/SFTP or another external destination. Add the publisher package under `plugins`, then configure named outputs and targets:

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
```

For SFTP, set `hostKeyFingerprint` to the server's OpenSSH SHA256 fingerprint, verified through a trusted channel. An administrator can obtain it on the server with `ssh-keygen -lf /path/to/ssh_host_ed25519_key.pub -E sha256`. The publisher checks every connection and rejects a mismatch. Without a fingerprint it does not authenticate the server, so credentials may be exposed to an impostor.

GitHub Pages can publish the same build to an explicitly named repository branch:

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

For a fine-grained GitHub personal access token, select the repository's owner and target repository, then set **Repository permissions > Contents** to **Read and write**. The account must have repository write access and be allowed to push to the deployment branch. Store the token in the site's `.env` file, not in source control. See [Build & deploy](/docs/08-build-and-deploy/) for token setup and troubleshooting.

The `cname` setting writes a root `CNAME` file; it does not create DNS records or change the repository's GitHub Pages settings.

Set `plugin` to the publisher's package name, not its display name. A target can also contain a list of services; selecting that target publishes to each service in order:

```yaml
publish:
  production:
    testing:
      - plugin: "@lvl99dotcom/edaha-plugin-sftp"
        serverUrl: "sftp.example.com"
        username: "deploy"
        password:
          env: "EDAHA_SFTP_PASSWORD"
        path: "/srv/www"
      - plugin: "@lvl99dotcom/edaha-plugin-github-pages"
        repository: "owner/repository"
        token:
          env: "EDAHA_PLUGIN_GITHUB_PAGES_TOKEN"
```

For an output with one publisher, place its `plugin` and options directly under the output instead of adding a target:

```yaml
publish:
  development:
    plugin: "@lvl99dotcom/edaha-plugin-sftp"
    name: "Development"
    serverUrl: "sftp.example.com"
    username: "deploy"
    password:
      env: "EDAHA_SFTP_PASSWORD"
    path: "/srv/www"
```

An optional `name` on any publisher configuration labels that service in the editor's publishing selector. Without it, the editor uses the output and target keys and, where needed, the plugin package name. The CLI's `--output` continues to use the output or `output.target` keys, not these names.

Publisher plugins run only in the Node.js CLI or editor backend. The editor browser does not receive or execute publisher code or credential values. Use `env` references or local private-key paths; editor-native secure secret storage is not implemented yet.

Publisher options marked `$edahaField.sensitive` accept only environment variables: use the field's `$edahaField.env`, or set the option to an `env` reference as shown above. Literal values and literal defaults for sensitive options are rejected.

### `reservedPaths`

Paths at the website's root that articles and article types can't use, e.g. the routes of another app that shares the website. They only matter when `path` is `""`.

- **Accepted values:** a list of lowercase paths (letters, numbers, `.`, `_` and `-`).
- **Default:** none

```yaml
reservedPaths: [app, api, jwks.json]
```

### `files`

The shared files folder: images and other files that any article can use, besides the files in its own folder. Articles refer to a shared file by its website path, e.g. `/files/2026/11/photo.jpg`, in their settings (such as `thumbnail`) and their body. The build copies the folder to that path, and stops if one of its files has the same path as an article's or a static file. While the folder has files, the first folder of its path (e.g. `files`) is reserved at the website's root, like [`reservedPaths`](#reservedpaths).

| Setting     | Description                                                                                                                                                    | Default       |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `dir`       | The folder, inside the site folder and apart from the articles, templates and static files folders. It doesn't have to exist.                                  | `files`       |
| `path`      | The website path articles use for shared files (lowercase folders).                                                                                            | `/files/`     |
| `url`       | The absolute URL the files are hosted at, e.g. on another server. Built pages use it instead of `path`.                                                        | none          |
| `outputDir` | With `url`, the folder the build copies the files into (instead of the website), so you can upload them there. Like `outputDir`, it is emptied on every build. | `build-files` |
| `uploadTo`  | Where the editor puts new uploads (see below).                                                                                                                 | `article`     |

`uploadTo` only changes where new uploads go. Articles can always use files in their own folder and in the shared folder.

| `uploadTo`      | New uploads go to                                                           |
| --------------- | --------------------------------------------------------------------------- |
| `article`       | The article's own folder.                                                   |
| `files`         | The shared folder.                                                          |
| `files-by-date` | A folder for the year and month they're uploaded in, e.g. `files/2026/11/`. |

```yaml
files:
  dir: files
  path: /files/
  url: https://static.example.com/
  outputDir: build-files
  uploadTo: files-by-date
```

Templates get the folder's address as `site.files.url` and `site.files.path` (see [Templating](/docs/05-templating/#template-data)).

### `theme`

The [theme](/docs/05-templating/#using-another-theme) that your own templates and static files override, instead of edaha.md's default theme. It's either a folder (with `templates/` and `static/`) or the name of an installed theme package.

- **Accepted values:** a folder path starting with `.` (relative to the site folder) or an absolute path, which can be outside the site folder; or a package name, found from the site folder like a plugin.
- **Default:** edaha.md's default theme (`@lvl99dotcom/edaha-theme-default`)

```yaml
theme: ../themes/my-theme
```

```yaml
theme: "@my-org/edaha-theme-blog"
```

The build stops if the folder or package isn't found.

### `types`

Settings for each article type, by its folder name. Each type can set:

| Setting       | Description                                                                                           | Default                       |
| ------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------- |
| `path`        | The type's URL path: lowercase kebab-case, or `""` for the website root.                              | The type's name               |
| `labelSingle` | The label for one article, e.g. "Article".                                                            | The name, capitalised         |
| `labelPlural` | The label for several articles, e.g. "Articles".                                                      | `labelSingle` followed by "s" |
| `generate`    | What is built for the type (see below), or `false` to build nothing.                                  | Everything                    |
| `metadata`    | The [custom settings](#metadata) the type uses, or `false` for none.                                  | All of them                   |
| `author`      | The author of the type's articles that don't name one, or `false` for none ([see](#author) `author`). | The site's `author`           |

`generate` has these settings, all `true` by default:

| Setting   | Builds                                                                |
| --------- | --------------------------------------------------------------------- |
| `article` | The type's article pages. Without them, nothing else is built either. |
| `list`    | The type's [list pages](/docs/06-lists/).                             |
| `feed`    | The type's RSS feed, and its articles in the tag and author feeds.    |
| `author`  | The type's author lists.                                              |
| `tag`     | The type's tag lists.                                                 |

```yaml
types:
  news:
    labelSingle: News
    labelPlural: News
  page:
    labelSingle: Page
    labelPlural: Pages
    # The website's own pages, at its root: page/index is "/", page/about is "/about/"
    path: ""
    generate:
      list: false
      feed: false
      author: false
      tag: false
```

- A type folder that isn't in `types` uses the defaults, with a warning.
- Types can't be called `tags` or `authors`, and no two types can have the same path.
- A type with `generate: false` builds nothing, but its articles are still checked for errors.

### `plugins`

The site's [embed plugins](/docs/07-embeds/), which render `<!-- embed:<key> -->` blocks. edaha.md has none of its own.

- **Accepted values:** a list of package names, found from the config file's folder (install them first). A JavaScript config file can also give the plugins themselves.
- **Default:** none

```yaml
plugins:
  - "@lvl99dotcom/edaha-plugin-youtube"
  - "@lvl99dotcom/edaha-plugin-mermaidjs"
```

```js
// edaha.config.mjs
import { vimeo } from "./embeds/vimeo.mjs";

export default {
  name: "My Site",
  description: "News and notes.",
  plugins: ["@lvl99dotcom/edaha-plugin-youtube", vimeo],
};
```

No two plugins can have the same key. See [Embeds](/docs/07-embeds/) for the plugins there are, and how to write one.

### `author`

The author of articles that don't name one (unless their type has its own `author`): their author lists and feeds use it, and the editor shows it in the author fields. `false` means no author: those articles have none, and aren't in any author's list.

- **Accepted values:** a name, `{ name, email, url }` like an article's `author`, or `false`.
- **Default:** the website's `name`

```yaml
author:
  name: Jo Bloggs
  email: jo@example.com
  url: https://example.com
types:
  docs:
    author: Docs team # docs articles without an author have this one
  page:
    author: false # pages without an author have none
```

An article chooses its own author, or `author: false` for none, whatever the defaults are.

### `metadata`

Custom settings articles can have besides the core ones (`type`, `status`, `date`, `title`, `template`, `author`, `excerpt`, `thumbnail`, `attachments` and `tags`), e.g. a featured image or a rating. Each is a [JSON Schema](https://json-schema.org/) under the key articles store it with, plus an `$edahaField` saying how the editor shows it.

- **Accepted values:** a map of keys (a letter or `_`, then letters, digits, `_` and `-`; not a core setting's name) to JSON Schemas.
- **Default:** none

```yaml
metadata:
  featured:
    title: Featured image # the label, and in messages (default: the key)
    description: A large image at the top of the article
    type: string
    $edahaField:
      info: JPG, PNG, GIF or WebP
      file:
        accept: image/jpg, image/png, image/gif, image/webp
  rating:
    type: number
    minimum: 0
    maximum: 10
    $edahaField:
      number:
        step: 1
types:
  news:
    metadata: [featured] # news articles use only "featured"
  docs:
    metadata: false # docs use none
  # Types without a metadata setting use them all
```

`$edahaField` has an optional `title`, `description` and `info` (shown under the label), and exactly one field kind, set to `true` or to its options:

Field titles support inline Markdown and safe inline HTML in the editor; descriptions and info also support block Markdown and safe block HTML, such as paragraphs and lists. Links work in descriptions and info; links in titles are shown as text. Scripts, event handlers, unsafe URLs and other unsupported HTML are removed. A schema's `title` and `description` are used the same way when the field does not override them.

| Field kind                                                               | Shows                                                                                                                                                                                                              |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `text`, `email`, `url`, `tel`, `color`, `date`, `time`, `datetime-local` | An input of that type.                                                                                                                                                                                             |
| `number`, `range`                                                        | A number input or slider, e.g. with `step`.                                                                                                                                                                        |
| `textarea`                                                               | A multi-line text box, e.g. with `rows`.                                                                                                                                                                           |
| `select`                                                                 | A dropdown of `options` (each a `value` and `title`, or the schema's `enum`), starting with "—" for none, unless an option's `value` is `""`, which is the "none" choice instead; `list: true` shows it as a list. |
| `checkbox`                                                               | A checkbox, for `type: boolean` (`true` or `false`). With `{ value: ... }`, it saves that value when checked and nothing when not.                                                                                 |
| `radio`                                                                  | Radio buttons for `options` (each with an optional `description`), or the schema's `enum`.                                                                                                                         |
| `file`                                                                   | A button opening the editor's file browser, to choose a file or upload one (e.g. with `accept`, the kind shown first).                                                                                             |

A `color` field keeps a value written without its `#` (e.g. `0687f5`) that way.

Options are the input's HTML attributes. JSON Schema's own keywords set them too: `minimum` and `maximum` become `min` and `max`, `minLength` and `maxLength` become `minlength` and `maxlength`, and `pattern` stays `pattern`; a field's own options win.

A `type: object` setting is a group of fields, one per property (each with its own `$edahaField`; `required` marks them). A `type: array` setting is a list with Add and Delete buttons, its `items` having the `$edahaField` (`maxItems` limits it). Or give the array itself an `$edahaField`, e.g. a `select` with `multiple: true`, to choose several at once.

```yaml
metadata:
  credit:
    title: Credit
    type: object
    properties:
      name:
        type: string
        $edahaField: { text: true }
      email:
        type: string
        format: email
        $edahaField: { email: true }
    required: [name]
  images:
    title: Images
    type: array
    items:
      type: string
      $edahaField:
        file: { accept: image/* }
    maxItems: 5
```

Each custom setting appears in a group of the editor's settings: `$edahaField.group` names the group (see `metadataGroups`), or is `{ key, after }` to come after a given setting in it. Without one, it's in the **Custom** group. A map's or list's `$edahaField` may set only its group.

```yaml
metadata:
  featured:
    type: string
    $edahaField:
      group:
        key: files
        after: thumbnail # right after the thumbnail
      file: true
```

#### Default values and conditions

`$edahaField` can also have:

- `defaultValue`: the value a field has when it has none (text, a number, `true`, `false` or `null`). The editor shows it, and saves it with the article.
- `env`: an environment variable used for a string field when it has no saved value. If the variable is missing, the field uses its default instead. An environment-backed value is read-only in the editor and is not saved to the article.
- `showWhen`: show the field only when these conditions match.
- `hideWhen`: hide the field when these conditions match.

A hidden field's value is left out: the editor doesn't save it, and templates don't get it. A field with both shows when `showWhen` matches and `hideWhen` doesn't. Conditions can use the other fields' values (with their defaults), so fields can show and hide as the author changes them.

Environment values in metadata or embed options can appear in the editor and the generated website; do not use them for secrets. Fields marked `$edahaField.sensitive` are supported only by publisher plugins. Builds reject sensitive metadata and embed fields; the editor removes their existing values when an article is saved so they can be cleaned up.

A condition is a list of a value's path, an operator, and a value: `=`, `!=`, `>`, `>=`, `<` and `<=` compare with one value (a missing value equals `null`); `in` and `not-in` check a list of values. Paths are relative to the object containing the field: a top-level field can use `layout` or `credit.name`, while a field inside `credit` uses `name`. Paths can use dot notation to reach values within that object. Prefix a path with `#root.` to refer to the top-level metadata or embed options instead, e.g. `#root.layout`. For article metadata, the root contains the custom settings used by that article type, not core fields such as `title`. Group conditions with `and` (all must match) or `or` (any must match), and nest groups; a list of groups must all match.

Conditions and defaults also apply inside lists. A condition on an object-valued item uses that item, and a condition on a field inside it uses the immediate object containing that field. Scalar items have no named local fields; use `#root.` to refer to a root value, or put a condition on the list itself to use its containing object's values. Hidden list items are omitted from the saved list; hidden properties are omitted from their item.

```yaml
metadata:
  entries:
    type: array
    items:
      type: object
      properties:
        enabled:
          type: boolean
          $edahaField: { checkbox: true }
        note:
          type: string
          $edahaField:
            text: true
            showWhen:
              and:
                - ["enabled", "=", true]
                - ["#root.showNotes", "=", true]
  showNotes:
    type: boolean
    $edahaField: { checkbox: true, defaultValue: true }
```

```yaml
metadata:
  layout:
    type: string
    enum: [slim, large]
    $edahaField:
      select: true
      defaultValue: large
  tracklist:
    type: boolean
    $edahaField:
      checkbox: true
      defaultValue: false
      hideWhen: [layout, "=", slim]
  coverNote:
    type: string
    $edahaField:
      text: true
      showWhen:
        or:
          - [layout, "=", large]
          - [tracklist, "=", true]
```

[Embed options](/docs/07-embeds/#defining-options) use the same fields and conditions.

Values are checked against their schemas with [ajv](https://ajv.js.org/), including formats like `uri` and `email`. Problems are described in plain words, e.g. "Rating must be at most 10" or "Credit name is required", and show above the field in the editor. The build and the editor stop with an error if a key is a core setting's name, a type lists a key that isn't defined, a value has no field kind or more than one, a default value or condition isn't valid, or a schema isn't valid.

### `metadataGroups`

The editor shows articles' settings in groups that open and close. These are built in, in this order:

| Group        | Settings                                                                    | Starts |
| ------------ | --------------------------------------------------------------------------- | ------ |
| `info`       | Type, status, slug, publication date and author.                            | Open   |
| `categorise` | Tags.                                                                       | Closed |
| `customise`  | Excerpt and template.                                                       | Open   |
| `files`      | Thumbnail, attachments, and the files in the article's folder (`uploaded`). | Open   |
| `custom`     | Custom settings without a group.                                            | Closed |

`metadataGroups` adds groups of your own, for [custom settings](#metadata) to be in.

- **Accepted values:** a map of keys (a letter, then letters, digits, `_` and `-`; not a built-in group's key) to a group's settings:

  - `title` (required): the group's heading.
  - `description`: shown above its settings.
  - `after`: the group it comes after. Without it, groups go at the end.
  - `openedByDefault`: whether it starts open (`true`) or closed (`false`, the default).

- **Default:** none

```yaml
metadataGroups:
  seo:
    title: Search engines
    description: How the article appears in search results.
    after: info
    openedByDefault: true
metadata:
  keywords:
    type: string
    $edahaField:
      group: seo
      text: true
```

A setting in a group that doesn't exist, or coming after a setting or group that isn't there, stops the build and the editor with an error.

## Commands

### `edaha build`

Builds the website into `outputDir`, and copies it into `publishDir` if that is set. See [Build & deploy](/docs/08-build-and-deploy/).

| Option                  | Description                                                                                  |
| ----------------------- | -------------------------------------------------------------------------------------------- |
| `-c`, `--config <file>` | The config file. Default: the first one found (see [Where it is found](#where-it-is-found)). |
| `--dir <folder>`        | The folder to look for a config file in. Default: the current folder.                        |
| `--site-url <url>`      | The website's absolute URL, for feeds. Default: `SITE_URL`, then `siteUrl`.                  |
| `--output-dir <folder>` | Build into this folder instead of `outputDir`, without copying into `publishDir`.            |

### `edaha check`

Checks your templates and the theme's for problems without building, and lists each one by file and line. See [Checking templates](/docs/05-templating/#checking-templates).

| Option                  | Description                                                                   |
| ----------------------- | ----------------------------------------------------------------------------- |
| `-c`, `--config <file>` | The config file, as for `edaha build`.                                        |
| `--dir <folder>`        | The folder to look for a config file in, as for `edaha build`.                |
| `--render`              | Also render every page as the build would, without writing anything.          |
| `--site-url <url>`      | With `--render`, the website's absolute URL, for feeds, as for `edaha build`. |

### `edaha editor`

Runs the [WYSIWYG editor](/docs/09-wysiwyg-editor/) on your computer.

| Option                  | Description                                                    |
| ----------------------- | -------------------------------------------------------------- |
| `-c`, `--config <file>` | The config file, as for `edaha build`.                         |
| `--dir <folder>`        | The folder to look for a config file in, as for `edaha build`. |
| `--port <number>`       | The port the editor listens on. Default: `5180`.               |

Every command also takes `-h` / `--help` and `-v` / `--version`.
