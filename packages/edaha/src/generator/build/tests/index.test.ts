import { writeFileSync } from "node:fs";
import {
  cp,
  mkdir,
  readdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import { THEME_DIR } from "../../../theme";
import { buildPublishItems } from "../../../publishing";
import * as coreApi from "../../../index";
import {
  buildSite,
  foundOn,
  DEFAULT_SITE_URL,
  resolveBuildDir,
  resolveOutputDir,
  resolvePublishDir,
  siteData,
  staticFiles,
} from "..";
import { defaultTypeConfig, parseConfig } from "../../config";

const FIXTURE = fileURLToPath(
  new URL("../../../shared/tests/fixtures/site", import.meta.url),
);
/** Copy the fixture site into a temporary workspace; it uses the default theme's templates */
const workspace = async () => {
  const root = await mkdtemp(join(tmpdir(), "edaha-build-"));
  const siteDir = join(root, "my-site");
  await cp(FIXTURE, siteDir, { recursive: true });
  return { root, siteDir };
};

/** Write a file into the workspace's site folder */
const writeSiteFile = async (
  { siteDir }: Space,
  file: string,
  contents: string,
) => {
  await mkdir(join(siteDir, file, ".."), { recursive: true });
  await writeFile(join(siteDir, file), contents);
};

type Space = Awaited<ReturnType<typeof workspace>>;

/** Add settings for the page type to the workspace's edahaconfig.yml */
const configurePages = async ({ siteDir }: Space, settings: string) =>
  writeFile(
    join(siteDir, "edahaconfig.yml"),
    `${await readFile(join(FIXTURE, "edahaconfig.yml"), "utf8")}  page:\n${settings}`,
  );

/** Write an article into the workspace */
const writeArticle = async (
  { siteDir }: Space,
  folder: string,
  source: string,
) => {
  await mkdir(join(siteDir, "articles", folder), { recursive: true });
  await writeFile(join(siteDir, "articles", folder, "article.md"), source);
};

/** Build the workspace's site without network access */
const build = async ({ siteDir }: Space, siteUrl?: string) => {
  const logger = { warn: vi.fn() };
  const fetch = vi.fn(() =>
    Promise.reject(new Error("offline")),
  ) as unknown as typeof globalThis.fetch;
  const result = await buildSite({ siteDir, siteUrl, logger, fetch });
  /** Read a published file */
  const read = (file: string) =>
    readFile(join(result.publishDir as string, file), "utf8");
  return { result, logger, read };
};

describe("resolveOutputDir", () => {
  it("should only allow folders inside the site folder, apart from its sources", () => {
    expect(resolveOutputDir("/site", "dist/www")).toBe("/site/dist/www");
    for (const dir of [".", "..", "../other", "/elsewhere"])
      expect(() => resolveOutputDir("/site", dir)).toThrow(
        '"outputDir" must be a folder inside the site folder',
      );
    for (const dir of ["articles", "templates/out", "static"])
      expect(() => resolveOutputDir("/site", dir)).toThrow(
        '"outputDir" must be apart from articles, templates, static',
      );
    const sources = ["site/content", "site/templates", "site/static"];
    expect(resolveOutputDir("/site", "articles", sources)).toBe(
      "/site/articles",
    );
    expect(resolveOutputDir("/site", "site/build", sources)).toBe(
      "/site/site/build",
    );
    for (const dir of ["site/content/out", "site/templates", "site"])
      expect(() => resolveOutputDir("/site", dir, sources)).toThrow(
        `"outputDir" must be apart from site/content, site/templates, site/static, got "${dir}"`,
      );
    // Errors name the setting
    expect(() =>
      resolveOutputDir("/site", "build", ["build"], "files.outputDir"),
    ).toThrow('"files.outputDir" must be apart from build, got "build"');
  });

  describe("build file exclusions", () => {
    it("excludes assets at copy time, including files added after enumeration", async () => {
      expect(coreApi.BUILD_FILE_EXCLUSION_SUPPORTED).toBe(true);
      const space = await workspace();
      const article = "articles/article/first";
      for (const file of [
        `${article}/nested/keep.txt`,
        `${article}/nested/skip.txt`,
        "static/skip.txt",
        "static/keep.txt",
        "files/skip.txt",
        "files/keep.txt",
      ])
        await writeSiteFile(space, file, file);
      const nested = join(space.siteDir, article, "nested");
      const outputNested = join(space.siteDir, "build/news/first/nested");
      let addedAsset = false;
      let addedOutput = false;
      const result = await buildSite({
        siteDir: space.siteDir,
        siteUrl: "https://example.com",
        excludeFile: (path) => {
          if (path === nested && !addedAsset) {
            addedAsset = true;
            writeFileSync(join(nested, "late-skip.txt"), "excluded");
          }
          if (path === outputNested && !addedOutput) {
            addedOutput = true;
            writeFileSync(join(outputNested, "late-skip.txt"), "excluded");
          }
          return path.endsWith("skip.txt");
        },
      });
      expect(addedAsset).toBe(true);
      expect(addedOutput).toBe(true);
      for (const file of [
        "news/first/nested/skip.txt",
        "news/first/nested/late-skip.txt",
        "skip.txt",
        "files/skip.txt",
      ]) {
        expect(result.files).not.toContain(file);
        await expect(
          readFile(join(result.publishDir!, file)),
        ).rejects.toThrow();
      }
      for (const file of [
        "news/first/nested/keep.txt",
        "keep.txt",
        "files/keep.txt",
      ])
        expect(
          await readFile(join(result.publishDir!, file), "utf8"),
        ).toContain("keep.txt");
    });

    it("excludes shared files hosted separately and propagates predicate errors", async () => {
      const space = await workspace();
      await writeSiteFile(space, "files/skip.txt", "skip");
      await writeSiteFile(space, "files/keep.txt", "keep");
      const config = join(space.siteDir, "edahaconfig.yml");
      await writeFile(
        config,
        `${await readFile(config, "utf8")}\nfiles:\n  url: https://files.example/\n`,
      );
      const result = await buildSite({
        siteDir: space.siteDir,
        siteUrl: "https://example.com",
        excludeFile: (path) => path.endsWith("skip.txt"),
      });
      expect(
        await readFile(join(result.filesOutputDir!, "keep.txt"), "utf8"),
      ).toBe("keep");
      await expect(
        readFile(join(result.filesOutputDir!, "skip.txt")),
      ).rejects.toThrow();
      await expect(
        buildSite({
          siteDir: space.siteDir,
          excludeFile: () => {
            throw new Error("exclusion failed");
          },
        }),
      ).rejects.toThrow("exclusion failed");
    });

    it("rechecks output files when creating publishing items", async () => {
      const space = await workspace();
      await writeSiteFile(space, "static/skip.txt", "skip");
      await writeSiteFile(space, "static/keep.txt", "keep");
      const result = await buildSite({
        siteDir: space.siteDir,
        siteUrl: "https://example.com",
      });
      const items = await buildPublishItems(
        result,
        result.articles,
        result.lists,
        (path) => path.endsWith("skip.txt"),
      );
      expect(items.map((item) => item.file.path)).toContain("keep.txt");
      expect(items.map((item) => item.file.path)).not.toContain("skip.txt");
    });

    it("omits excluded article alternates from publisher metadata", async () => {
      const space = await workspace();
      const result = await buildSite({
        siteDir: space.siteDir,
        siteUrl: "https://example.com",
      });
      const article = result.articles.find((item) => item.slug === "first")!;
      article.alternates.push({
        extension: "json",
        type: "application/json",
        url: `${article.url}index.json`,
      });
      const alternate = join(result.outputDir, "news/first/index.json");
      await writeFile(alternate, "{}");
      result.files.push("news/first/index.json");
      const items = await buildPublishItems(
        result,
        [article],
        [],
        (path) => path === alternate,
      );
      const published = items.find((item) => item.kind === "article");
      expect(
        published?.kind === "article" && published.article?.alternates,
      ).toEqual([]);
      expect(items.map((item) => item.file.path)).not.toContain(
        "news/first/index.json",
      );
    });
  });
});

describe("siteData", () => {
  it("should give the website's name, description, absolute URL, home URL and types", () => {
    const config = parseConfig({
      name: "Site",
      description: "Updates",
      path: "docs",
    });
    expect(
      siteData(config, { news: defaultTypeConfig("news") }, "https://e.com/"),
    ).toEqual({
      name: "Site",
      description: "Updates",
      url: "https://e.com",
      baseUrl: "",
      path: "/docs/",
      // Without an author setting, articles' default author is the website
      author: { name: "Site" },
      types: { news: { ...defaultTypeConfig("news"), url: "/docs/news/" } },
      // Shared files are published at files.path (not under the site's path)
      files: { url: "/files/", path: "/files/" },
    });
    expect(siteData({ ...config, path: "" }, {}, "https://e.com").path).toBe(
      "/",
    );
    // A website in a sub-folder: every URL starts with its base URL
    const sub = siteData(
      config,
      { news: defaultTypeConfig("news") },
      "https://lvl99.github.io/edaha.md/",
    );
    expect(sub.url).toBe("https://lvl99.github.io/edaha.md");
    expect(sub.baseUrl).toBe("/edaha.md");
    expect(sub.path).toBe("/edaha.md/docs/");
    expect(sub.types.news?.url).toBe("/edaha.md/docs/news/");
    expect(sub.files).toEqual({
      url: "/edaha.md/files/",
      path: "/edaha.md/files/",
    });
    // Shared files hosted elsewhere
    expect(
      siteData(
        {
          ...config,
          files: { ...config.files, url: "https://static.example.com/" },
        },
        {},
        "https://e.com",
      ).files,
    ).toEqual({ url: "https://static.example.com/", path: "/files/" });
    expect(
      siteData({ ...config, author: { name: "Matt" } }, {}, "https://e.com")
        .author,
    ).toEqual({ name: "Matt" });
    expect(
      siteData({ ...config, author: false }, {}, "https://e.com").author,
    ).toBeUndefined();
  });
});

describe("resolveBuildDir", () => {
  const sources = ["articles", "templates", "static", "files"];

  it("should allow any folder apart from the site's sources", () => {
    expect(resolveBuildDir("/tmp/preview", "/work/site", sources)).toBe(
      "/tmp/preview",
    );
    expect(resolveBuildDir("/work/site/preview", "/work/site", sources)).toBe(
      "/work/site/preview",
    );
  });

  it("should refuse the site folder, folders it's in, and its source folders", () => {
    for (const dir of ["/work/site", "/work", "/"])
      expect(() => resolveBuildDir(dir, "/work/site", sources)).toThrow(
        `The "outputDir" option must not be the site folder or a folder it's in, got "${dir}"`,
      );
    for (const dir of ["/work/site/articles", "/work/site/static/out"])
      expect(() => resolveBuildDir(dir, "/work/site", sources)).toThrow(
        'The "outputDir" option must be apart from articles, templates, static, files',
      );
  });
});

describe("resolvePublishDir", () => {
  it("should allow any folder apart from the site folder", () => {
    expect(resolvePublishDir("/work/site", "../app/dist")).toBe(
      "/work/app/dist",
    );
    expect(resolvePublishDir("/work/site", "/srv/www")).toBe("/srv/www");
    for (const dir of [".", "dist", "..", "/"])
      expect(() => resolvePublishDir("/work/site", dir)).toThrow(
        '"publishDir" must be a folder apart from the site folder',
      );
  });
});

describe("staticFiles", () => {
  it("should list static files, later folders overriding earlier ones, and skip missing folders", async () => {
    const root = await mkdtemp(join(tmpdir(), "edaha-static-"));
    await mkdir(join(root, "theme/fonts"), { recursive: true });
    await mkdir(join(root, "site"), { recursive: true });
    await writeFile(join(root, "theme/site.css"), "theme");
    await writeFile(join(root, "theme/fonts/a.woff2"), "font");
    await writeFile(join(root, "site/site.css"), "site");
    expect(
      await staticFiles([
        join(root, "theme"),
        join(root, "site"),
        join(root, "missing"),
      ]),
    ).toEqual(
      new Map([
        ["fonts/a.woff2", join(root, "theme/fonts/a.woff2")],
        ["site.css", join(root, "site/site.css")],
      ]),
    );
  });
});

describe("buildSite", () => {
  it("reports each generated file with its relative path and byte size", async () => {
    const space = await workspace();
    const onFileGenerated = vi.fn();
    const result = await buildSite({
      siteDir: space.siteDir,
      logger: { warn: vi.fn() },
      fetch: vi.fn(() => Promise.reject(new Error("offline"))),
      onFileGenerated,
    });

    expect(onFileGenerated).toHaveBeenCalledTimes(result.files.length);
    const generatedPaths = onFileGenerated.mock.calls
      .map(([file]) => file.path)
      .sort();
    expect(generatedPaths).toEqual([...result.files].sort());
    expect(onFileGenerated.mock.calls[0]?.[0]).toMatchObject({
      path: expect.any(String),
      size: expect.any(Number),
      elapsedMs: expect.any(Number),
    });
    expect(onFileGenerated.mock.calls[0]?.[0].size).toBeGreaterThan(0);
    expect(onFileGenerated.mock.calls[0]?.[0].elapsedMs).toBeGreaterThanOrEqual(
      0,
    );
  });

  it("should build articles, lists and feeds at their types' paths and publish them", async () => {
    const space = await workspace();
    const { result, logger, read } = await build(space, "https://example.com/");

    // The default build folder
    expect(result.outputDir).toBe(join(space.siteDir, "build"));
    expect(result.publishDir).toBe(join(space.root, "site"));
    expect(result.articles.map((a) => `${a.type}/${a.slug}`)).toEqual([
      "article/first",
      "article/hidden",
      "article/second",
      "page/about-us",
    ]);
    expect(result.files).toEqual([
      // The default theme's stylesheet
      "base.css",
      "news/authors/matt-scheurich/feed.xml",
      "news/authors/matt-scheurich/index.html",
      "news/authors/zoe-angstrom/feed.xml",
      "news/authors/zoe-angstrom/index.html",
      "news/feed.xml",
      "news/first/guide.pdf",
      "news/first/index.html",
      "news/first/thumb.png",
      "news/hidden/index.html",
      "news/index.html",
      "news/second/index.html",
      "news/tags/news/feed.xml",
      "news/tags/news/index.html",
      "news/tags/release-notes/feed.xml",
      "news/tags/release-notes/index.html",
      "page/about-us/index.html",
      "page/authors/test-news/feed.xml",
      "page/authors/test-news/index.html",
      "page/feed.xml",
      "page/index.html",
    ]);
    expect(logger.warn.mock.calls.map(([message]) => message)).toEqual([
      'articles/page: type "page" is not in edahaconfig.yml; using the default settings',
      "articles/article/no-article: no article.md; skipped",
      // The page type has its own templates folder, without a list template
      "Template page/list.njk not found; using article/list.njk",
      // Embeds are rendered with the pages that show them, and warned about once
      'articles/article/first: no embed plugin with the key "youtube"; shown as it is',
    ]);

    // The article page, its assets and the shared footer
    const first = await read("news/first/index.html");
    expect(first).toContain("<title>First article | Test News</title>");
    // The article's excerpt, not the site's description
    expect(first).toMatch(
      /<meta name="description" content="Intro with a link/,
    );
    // The site has no embed plugins, so its YouTube embed is a link
    expect(first).toContain(
      '<p class="embed-link"><a href="https://youtu.be/aju_UB5VIf8">',
    );
    expect(first).toContain('<img src="/news/first/thumb.png" alt="an image">');
    expect(first).toContain('<a href="/news/first/guide.pdf">');
    expect(first).toContain("(application/pdf, 13 bytes)");
    // The author's name, not linked
    expect(first).toContain("Zoë Ångström");
    expect(first).not.toContain('href="/news/authors/zoe-angstrom/"');
    expect(first).toContain(
      '<a href="/news/tags/release-notes/">Release Notes</a>',
    );
    expect(first).toContain('<li><a href="/news/">Articles</a></li>');
    // The theme's footer links to each type's list
    expect(first).toMatch(
      /<footer class="site-footer">[\s\S]*<a href="\/news\/">Articles<\/a>[\s\S]*<a href="\/page\/">Pages<\/a>/,
    );
    expect(
      await readFile(join(result.publishDir!, "news/first/guide.pdf"), "utf8"),
    ).toBe("%PDF-1.4 test");

    // Lists: drafts and unlisted articles are left out, newest first
    const list = await read("news/index.html");
    expect(list).toContain("<title>Articles | Test News</title>");
    expect(list.indexOf("First article")).toBeLessThan(
      list.indexOf("Second article"),
    );
    expect(list).not.toContain("Hidden article");
    expect(list).not.toContain("Not ready");
    expect(list).toContain("Intro with a");
    expect(list).not.toContain("The rest.");
    const tag = await read("news/tags/release-notes/index.html");
    expect(tag).toContain("<title>Release Notes | Test News</title>");
    expect(tag).toContain('<li><a href="/news/">Articles</a></li>');
    expect(tag).toContain('Articles tagged "Release Notes".');
    expect(await read("news/authors/zoe-angstrom/index.html")).toContain(
      "Articles by Zoë Ångström.",
    );

    // Feeds use absolute URLs
    const feed = await read("news/feed.xml");
    expect(feed).toMatch(
      /^<\?xml version="1.0" encoding="UTF-8"\?>\n<rss version="2.0"/,
    );
    expect(feed).toContain("<title>Articles | Test News</title>");
    expect(feed).toContain("<link>https://example.com/news/first/</link>");
    expect(feed).toContain("<pubDate>Mon, 19 Oct 2026 09:54:00 GMT</pubDate>");
    expect(feed).toContain("<author>zoe@example.com (Zoë Ångström)</author>");
    expect(feed).toContain(
      "&lt;img src=&quot;https://example.com/news/first/thumb.png&quot;",
    );
    expect(feed).not.toContain("Hidden article");
  });

  it("should follow each type's generate settings", async () => {
    const space = await workspace();
    await configurePages(
      space,
      "    generate:\n      list: false\n      feed: false\n      author: false\n      tag: false\n",
    );
    const { result, logger, read } = await build(space, "https://example.com");
    expect(logger.warn.mock.calls.flat().join()).not.toContain(
      "is not in edahaconfig.yml",
    );
    // The page is built, but in no lists or feeds
    expect(result.files.filter((file) => file.startsWith("page/"))).toEqual([
      "page/about-us/index.html",
    ]);
    // Its page doesn't link to lists it isn't in
    const page = await read("page/about-us/index.html");
    expect(page).not.toContain('href="/page/authors/test-news/"');
    expect(page).not.toContain('href="/page/"');
  });

  it("should build only a feed for a type without list pages", async () => {
    const space = await workspace();
    await configurePages(
      space,
      "    generate:\n      list: false\n      author: false\n",
    );
    const { result } = await build(space, "https://example.com");
    expect(result.files.filter((file) => file.startsWith("page/"))).toEqual([
      "page/about-us/index.html",
      "page/feed.xml",
    ]);
  });

  it("should build nothing for a type with generate: false, but still check its articles", async () => {
    const space = await workspace();
    await configurePages(space, "    generate: false\n");
    const { result } = await build(space, "https://example.com");
    expect(result.files.some((file) => file.startsWith("page/"))).toBe(false);
    expect(result.articles.map((a) => a.type)).not.toContain("page");

    await writeArticle(space, "page/broken", "<!--yaml\ndate: nope\n-->");
    await expect(build(space, "https://example.com")).rejects.toThrow(
      'articles/page/broken: "date" must be an ISO 8601 timestamp',
    );
  });

  it("should leave out tag links and feeds when a type isn't in tag lists or feeds", async () => {
    const space = await workspace();
    await writeFile(
      join(space.siteDir, "edahaconfig.yml"),
      (await readFile(join(FIXTURE, "edahaconfig.yml"), "utf8")).replace(
        "path: news\n",
        "path: news\n    generate:\n      tag: false\n      feed: false\n",
      ),
    );
    const { result, read } = await build(space, "https://example.com");
    const first = await read("news/first/index.html");
    expect(first).toContain("Release Notes");
    expect(first).not.toContain('href="/news/tags/release-notes/"');
    expect(result.files).not.toContain("news/feed.xml");
    const list = await read("news/index.html");
    expect(list).not.toContain("RSS feed");
    expect(list).not.toContain('type="application/rss+xml"');
  });

  it("should build index articles in place of their type's list, with the list's articles", async () => {
    const space = await workspace();
    await configurePages(
      space,
      "    path: ''\n    generate:\n      list: false\n      feed: false\n      author: false\n      tag: false\n",
    );
    await writeArticle(
      space,
      "page/index",
      "<!--yaml\ndate: 2026-10-19\ntemplate: home\n-->\n# Welcome\n\nHello!",
    );
    await writeArticle(
      space,
      "article/index",
      "<!--yaml\ndate: 2026-10-19\n-->\n# All the news\n\nLatest below.",
    );
    // A template that shows the type's list
    await writeSiteFile(
      space,
      "templates/article/single.njk",
      "{{ article.title }}{% for item in list.articles %}|{{ item.title }}{% endfor %}",
    );
    const { result, read } = await build(space, "https://example.com");
    // page/index is the website's front page, page/about-us is at the root
    // The front page's title is in the page title, and its body is the page's main content
    expect(await read("index.html")).toContain("| Welcome</title>");
    expect(await read("index.html")).toMatch(
      /<div class="home-body">\s*<p>Hello!<\/p>/,
    );
    expect(await read("index.html")).not.toContain('aria-label="Breadcrumb"');
    expect(result.files).toContain("about-us/index.html");
    // article/index replaces the news list, which keeps its feed; it isn't in its own list or feed
    expect(await read("news/index.html")).toBe(
      "All the news|First article|Second article",
    );
    expect(result.files).toContain("news/feed.xml");
    expect(await read("news/feed.xml")).not.toContain("All the news");
  });

  it("should remove what the previous build published, and refuse to replace other files", async () => {
    const space = await workspace();
    const { result } = await build(space, "https://example.com");
    await writeFile(
      join(space.siteDir, "articles/article/second/article.md"),
      "<!--yaml\nstatus: draft\ndate: 2026-10-18\n-->\n# Gone",
    );
    const { read } = await build(space, "https://example.com");
    await expect(read("news/second/index.html")).rejects.toThrow();
    await expect(read("news/first/index.html")).resolves.toContain(
      "First article",
    );

    // A file the build didn't publish
    await writeFile(join(result.publishDir!, "news/second.html"), "");
    await mkdir(join(result.publishDir!, "news/second"), { recursive: true });
    await writeFile(
      join(space.siteDir, "articles/article/second/article.md"),
      "<!--yaml\ndate: 2026-10-18\n-->\n# Back",
    );
    await writeFile(
      join(result.publishDir!, "news/second/index.html"),
      "not the build's",
    );
    await expect(build(space, "https://example.com")).rejects.toThrow(
      'news/second/index.html is already in "publishDir" (../site)',
    );
  });

  it("should publish the static folder at the website's root, refusing files that clash with articles'", async () => {
    const space = await workspace();
    await mkdir(join(space.siteDir, "static/fonts"), { recursive: true });
    await writeFile(join(space.siteDir, "static/style.css"), "body {}");
    await writeFile(join(space.siteDir, "static/fonts/a.woff2"), "font");
    const { result, read } = await build(space, "https://example.com");
    await expect(read("style.css")).resolves.toBe("body {}");
    await expect(read("fonts/a.woff2")).resolves.toBe("font");
    expect(result.files).toEqual(
      expect.arrayContaining(["style.css", "fonts/a.woff2"]),
    );
    await mkdir(join(space.siteDir, "static/news/first"), { recursive: true });
    await writeFile(join(space.siteDir, "static/news/first/index.html"), "");
    await expect(build(space, "https://example.com")).rejects.toThrow(
      "static/news/first/index.html has the same path as an article's file",
    );
  });

  it("should require the publish folder to be apart from the site folder", async () => {
    const space = await workspace();
    for (const publishDir of ["dist", ".", "out", ".."]) {
      await writeFile(
        join(space.siteDir, "edahaconfig.yml"),
        (await readFile(join(FIXTURE, "edahaconfig.yml"), "utf8")).replace(
          "publishDir: ../site",
          `publishDir: ${publishDir}`,
        ),
      );
      await expect(
        build(space, "https://example.com"),
        publishDir,
      ).rejects.toThrow(
        'edahaconfig.yml: "publishDir" must be a folder apart from the site folder',
      );
    }
  });

  it("should only write to the output folder when there is no publish folder", async () => {
    const space = await workspace();
    await writeFile(
      join(space.siteDir, "edahaconfig.yml"),
      (await readFile(join(FIXTURE, "edahaconfig.yml"), "utf8")).replace(
        "publishDir: ../site\n",
        "",
      ),
    );
    const { result } = await build(space, "https://example.com");
    expect(result.publishDir).toBeUndefined();
    expect(
      await readFile(join(result.outputDir, "news/first/index.html"), "utf8"),
    ).toContain("First article");
    // A second build replaces the first
    await expect(build(space, "https://example.com")).resolves.toBeDefined();
  });

  it("should use the site's templates and static files over the theme's", async () => {
    const space = await workspace();
    await writeSiteFile(
      space,
      "templates/layouts/html.njk",
      "Site layout: {% block main %}{% endblock %}",
    );
    await writeSiteFile(space, "static/site.css", "site");
    const { read } = await build(space, "https://example.com");
    expect(await read("news/first/index.html")).toMatch(/^Site layout: /);
    expect(await read("site.css")).toBe("site");
  });

  it("should publish the shared files folder at its path, for articles to use", async () => {
    const space = await workspace();
    await writeSiteFile(space, "files/2026/11/logo.png", "png");
    await writeArticle(
      space,
      "article/shared",
      "<!--yaml\ndate: 2026-10-19\nthumbnail: /files/2026/11/logo.png\n-->\n# Shared\n\n![Logo](/files/2026/11/logo.png)",
    );
    await writeSiteFile(
      space,
      "templates/article/single.njk",
      "{{ article.thumbnail }}|{{ article.bodyHtml | safe }}|{{ site.files.url }}",
    );
    const { result, read } = await build(space, "https://example.com/blog");
    expect(result.files).toContain("files/2026/11/logo.png");
    expect(await read("files/2026/11/logo.png")).toBe("png");
    expect(result.filesOutputDir).toBeUndefined();
    expect(await read("news/shared/index.html")).toBe(
      '/blog/files/2026/11/logo.png|<p><img src="/blog/files/2026/11/logo.png" alt="Logo"></p>\n|/blog/files/',
    );
  });

  it("should build into another folder with the outputDir option, without publishing or changing the site's build", async () => {
    const space = await workspace();
    await writeArticle(
      space,
      "article/first",
      "<!--yaml\ndate: 2026-10-19\n-->\n# First",
    );
    const elsewhere = join(space.root, "preview");
    await mkdir(elsewhere);
    await writeFile(join(elsewhere, "old.html"), "old");
    const result = await buildSite({
      siteDir: space.siteDir,
      outputDir: elsewhere,
      logger: { warn: vi.fn() },
    });
    expect(result.outputDir).toBe(elsewhere);
    expect(result.publishDir).toBeUndefined();
    expect(result.files).toContain("news/first/index.html");
    expect(result.files).not.toContain("old.html");
    await expect(
      readFile(join(elsewhere, "news/first/index.html"), "utf8"),
    ).resolves.toContain("First");
    // The site's own build and publish folders are left as they are
    await expect(readdir(join(space.siteDir, "build"))).rejects.toThrow();
    await expect(readdir(join(space.root, "site"))).rejects.toThrow();
    await expect(
      buildSite({ siteDir: space.siteDir, outputDir: space.siteDir }),
    ).rejects.toThrow("must not be the site folder");
  });

  it("should leave out shared files hosted elsewhere when building into another folder", async () => {
    const space = await workspace();
    await writeFile(
      join(space.siteDir, "edahaconfig.yml"),
      `${await readFile(join(FIXTURE, "edahaconfig.yml"), "utf8")}files:\n  dir: shared\n  path: /media/\n  url: https://static.example.com\n  outputDir: out-files\n`,
    );
    await writeSiteFile(space, "shared/logo.png", "png");
    const elsewhere = join(space.root, "preview");
    const result = await buildSite({
      siteDir: space.siteDir,
      outputDir: elsewhere,
      logger: { warn: vi.fn() },
    });
    expect(result.filesOutputDir).toBeUndefined();
    expect(result.files).not.toContain("media/logo.png");
    await expect(readdir(join(space.siteDir, "out-files"))).rejects.toThrow();
  });

  it("should copy shared files hosted elsewhere into their own folder, and link to them there", async () => {
    const space = await workspace();
    await writeFile(
      join(space.siteDir, "edahaconfig.yml"),
      `${await readFile(join(FIXTURE, "edahaconfig.yml"), "utf8")}files:\n  dir: shared\n  path: /media/\n  url: https://static.example.com\n  outputDir: out-files\n`,
    );
    await writeSiteFile(space, "shared/logo.png", "png");
    await writeArticle(
      space,
      "article/shared",
      "<!--yaml\ndate: 2026-10-19\nthumbnail: /media/logo.png\n-->\n# Shared\n\n![Logo](/media/logo.png)",
    );
    await writeSiteFile(
      space,
      "templates/article/single.njk",
      "{{ article.thumbnail }}|{{ article.bodyHtml | safe }}",
    );
    const { result, read } = await build(space);
    expect(result.filesOutputDir).toBe(join(space.siteDir, "out-files"));
    expect(
      await readFile(join(space.siteDir, "out-files/logo.png"), "utf8"),
    ).toBe("png");
    expect(result.files).not.toContain("media/logo.png");
    expect(await read("news/shared/index.html")).toBe(
      'https://static.example.com/logo.png|<p><img src="https://static.example.com/logo.png" alt="Logo"></p>\n',
    );
    // Emptied on every build
    await rm(join(space.siteDir, "shared/logo.png"));
    await rm(join(space.root, "site"), { recursive: true });
    await writeArticle(
      space,
      "article/shared",
      "<!--yaml\ndate: 2026-10-19\n-->\n# Shared",
    );
    await build(space);
    await expect(
      readFile(join(space.siteDir, "out-files/logo.png")),
    ).rejects.toThrow();
  });

  it("should reserve the shared files' path, and stop when a shared file has another file's path", async () => {
    const space = await workspace();
    await configurePages(space, '    path: ""\n');
    await writeSiteFile(space, "files/site.css", "shared");
    await writeSiteFile(space, "static/files/site.css", "static");
    await expect(build(space)).rejects.toThrow(
      "files/site.css has the same path as an article's or a static file",
    );
    await rm(join(space.siteDir, "files/site.css"));
    await writeSiteFile(space, "files/logo.png", "png");
    await writeArticle(
      space,
      "page/files",
      "<!--yaml\ndate: 2026-10-19\n-->\n# Files",
    );
    await expect(build(space)).rejects.toThrow("files");
    // Without shared files, the path is free
    await rm(join(space.siteDir, "files"), { recursive: true });
    await expect(build(space)).resolves.toBeDefined();
  });

  it("should render every template of a name to a file with its output extension", async () => {
    const space = await workspace();
    await writeSiteFile(
      space,
      "templates/article/single.json.njk",
      '{"title": {{ article.title | json }}, "url": "{{ article.url }}"}',
    );
    await writeSiteFile(
      space,
      "templates/article/list.json.njk",
      '{"page": {{ list.pagination.page.index }}, "feed": "{{ list.feedUrl }}"}',
    );
    await writeSiteFile(
      space,
      "templates/layouts/rssfeed.json.njk",
      '{"articles": {{ list.articles | length }}}',
    );
    const { result, read } = await build(space, "https://example.com");
    expect(
      result.files.filter((file) =>
        /^news\/(first\/)?(index|feed)\./.test(file),
      ),
    ).toEqual([
      "news/feed.json",
      "news/feed.xml",
      "news/first/index.html",
      "news/first/index.json",
      "news/index.html",
      "news/index.json",
    ]);
    expect(JSON.parse(await read("news/first/index.json"))).toEqual({
      title: "First article",
      url: "/news/first/",
    });
    // Lists link to the XML feed when there is one
    expect(JSON.parse(await read("news/index.json"))).toEqual({
      page: 1,
      feed: "/news/feed.xml",
    });
    expect(JSON.parse(await read("news/feed.json"))).toHaveProperty("articles");
    expect(await read("news/first/index.html")).toContain("<title>");
    // The theme's pages link to their other outputs, and lists to their feeds
    expect(await read("news/first/index.html")).toContain(
      '<link rel="alternate" type="application/json" href="/news/first/index.json" />',
    );
    const list = await read("news/index.html");
    expect(list).toContain(
      '<link rel="alternate" type="application/json" href="/news/index.json" />',
    );
    expect(list).toContain(
      '<link rel="alternate" type="application/json" title="Articles | Test News" href="/news/feed.json" />',
    );
    expect(list).toContain(
      '<link rel="alternate" type="application/rss+xml" title="Articles | Test News" href="/news/feed.xml" />',
    );
  });

  it("should give templates the other outputs of articles and list pages, and lists' feeds", async () => {
    const space = await workspace();
    await writeSiteFile(
      space,
      "templates/article/single.json.njk",
      "{{ article.alternates | json }}",
    );
    await writeSiteFile(
      space,
      "templates/article/list.json.njk",
      "{{ list.alternates | json }}",
    );
    await writeSiteFile(
      space,
      "templates/layouts/rssfeed.txt.njk",
      "{{ list.feeds | json }}",
    );
    const { read } = await build(space, "https://example.com");
    const json = { extension: "json", type: "application/json" };
    expect(JSON.parse(await read("news/first/index.json"))).toEqual([
      { ...json, url: "/news/first/index.json" },
    ]);
    expect(JSON.parse(await read("news/index.json"))).toEqual([
      { ...json, url: "/news/index.json" },
    ]);
    expect(JSON.parse(await read("news/feed.txt"))).toEqual([
      { extension: "txt", type: "text/plain", url: "/news/feed.txt" },
      { extension: "xml", type: "application/rss+xml", url: "/news/feed.xml" },
    ]);
  });

  it("should link lists to the feed's only output, whatever its extension", async () => {
    const space = await workspace();
    await writeSiteFile(
      space,
      "templates/article/list.njk",
      "{{ list.feedUrl }}",
    );
    // Without the theme's XML feed: a theme folder of its own, with a JSON feed only
    const theme = join(space.root, "theme");
    await cp(join(THEME_DIR, "templates"), join(theme, "templates"), {
      recursive: true,
    });
    await rm(join(theme, "templates", "layouts", "rssfeed.xml.njk"));
    await writeFile(
      join(theme, "templates", "layouts", "rssfeed.json.njk"),
      "{}",
    );
    const result = await buildSite({
      siteDir: space.siteDir,
      siteUrl: "https://example.com",
      themeDir: theme,
      logger: { warn: vi.fn() },
      fetch: vi.fn() as unknown as typeof globalThis.fetch,
    });
    expect(result.files).toContain("news/feed.json");
    expect(result.files).not.toContain("news/feed.xml");
    expect(
      await readFile(
        join(result.publishDir as string, "news/index.html"),
        "utf8",
      ),
    ).toBe("/news/feed.json");
  });

  it("should give templates the page's type and whether it is an article or a list", async () => {
    const space = await workspace();
    const flags =
      '{{ type }} article={{ isArticle }} list={{ isList }}{% if type == "article" and isArticle %} news article{% endif %}';
    for (const file of [
      "templates/article/single.njk",
      "templates/article/list.njk",
      "templates/page/single.njk",
      "templates/layouts/rssfeed.njk",
    ])
      await writeSiteFile(space, file, flags);
    const { read } = await build(space, "https://example.com");
    expect(await read("news/first/index.html")).toBe(
      "article article=true list=false news article",
    );
    expect(await read("news/index.html")).toBe(
      "article article=false list=true",
    );
    expect(await read("news/feed.xml")).toBe("article article=false list=true");
    expect(await read("page/about-us/index.html")).toBe(
      "page article=true list=false",
    );
  });

  it("should use the templatesDir and staticDir folders", async () => {
    const space = await workspace();
    await writeFile(
      join(space.siteDir, "edahaconfig.yml"),
      `templatesDir: site/templates\nstaticDir: site/static\n${await readFile(join(FIXTURE, "edahaconfig.yml"), "utf8")}`,
    );
    await writeSiteFile(
      space,
      "site/templates/layouts/html.njk",
      "Site layout: {% block main %}{% endblock %}",
    );
    // Not used: templates/ and static/ are no longer the site's folders
    await writeSiteFile(space, "templates/layouts/html.njk", "Unused");
    await writeSiteFile(space, "site/static/site.css", "site");
    const { read } = await build(space, "https://example.com");
    expect(await read("news/first/index.html")).toMatch(/^Site layout: /);
    expect(await read("site.css")).toBe("site");
  });

  it("should use another theme folder when given one", async () => {
    const space = await workspace();
    const theme = join(space.root, "theme");
    await cp(join(THEME_DIR, "templates"), join(theme, "templates"), {
      recursive: true,
    });
    await mkdir(join(theme, "static"));
    await writeFile(join(theme, "static/theme.css"), "other theme");
    const result = await buildSite({
      siteDir: space.siteDir,
      themeDir: theme,
      siteUrl: "https://example.com",
      logger: { warn: vi.fn() },
      fetch: (() => Promise.reject(new Error("offline"))) as never,
    });
    expect(result.files).toContain("theme.css");
    expect(result.files).not.toContain("site.css");
  });

  it("should use the theme named in the config file, unless given another", async () => {
    const space = await workspace();
    const theme = join(space.root, "themes/blog");
    await cp(join(THEME_DIR, "templates"), join(theme, "templates"), {
      recursive: true,
    });
    await mkdir(join(theme, "static"));
    await writeFile(join(theme, "static/blog.css"), "blog theme");
    const config = join(space.siteDir, "edahaconfig.yml");
    await writeFile(
      config,
      `${await readFile(config, "utf8")}\ntheme: ../themes/blog\n`,
    );
    const options = {
      siteDir: space.siteDir,
      siteUrl: "https://example.com",
      logger: { warn: vi.fn() },
      fetch: (() => Promise.reject(new Error("offline"))) as never,
    };
    const result = await buildSite(options);
    expect(result.files).toContain("blog.css");
    expect(result.files).not.toContain("base.css");
    const given = await buildSite({ ...options, themeDir: THEME_DIR });
    expect(given.files).toContain("base.css");
    expect(given.files).not.toContain("blog.css");
  });

  it("should reject slugs and type paths that clash with other URLs", async () => {
    const tags = await workspace();
    await writeArticle(
      tags,
      "article/tags",
      "<!--yaml\ndate: 2026-10-19\n-->\n# Tags",
    );
    await expect(build(tags, "https://example.com")).rejects.toThrow(
      'articles/article/tags: the slug "tags" is used by tag lists',
    );

    const app = await workspace();
    await writeFile(
      join(app.siteDir, "edahaconfig.yml"),
      `reservedPaths: [app]\n${await readFile(join(FIXTURE, "edahaconfig.yml"), "utf8")}  page:\n    path: ''\n`,
    );
    await writeArticle(
      app,
      "page/app",
      "<!--yaml\ndate: 2026-10-19\n-->\n# App",
    );
    await expect(build(app, "https://example.com")).rejects.toThrow(
      'articles/page/app: the slug "app" is reserved',
    );

    const same = await workspace();
    await configurePages(same, "    path: news\n");
    await expect(build(same, "https://example.com")).rejects.toThrow(
      'edahaconfig.yml: types "article" and "page" have the same path "news"',
    );
  });

  it("should warn when SITE_URL and siteUrl are missing", async () => {
    const space = await workspace();
    const { logger, read } = await build(space);
    expect(logger.warn).toHaveBeenCalledWith(
      `SITE_URL is not set and edahaconfig.yml has no "siteUrl"; feeds will link to ${DEFAULT_SITE_URL}`,
    );
    expect(await read("news/feed.xml")).toContain(
      `<link>${DEFAULT_SITE_URL}/news/</link>`,
    );
  });

  it("should use siteUrl from edahaconfig.yml when SITE_URL is missing", async () => {
    const space = await workspace();
    await writeFile(
      join(space.siteDir, "edahaconfig.yml"),
      `siteUrl: http://127.0.0.1:5002\n${await readFile(join(FIXTURE, "edahaconfig.yml"), "utf8")}`,
    );
    const { logger, read } = await build(space);
    expect(logger.warn).not.toHaveBeenCalledWith(
      expect.stringContaining("SITE_URL"),
    );
    expect(await read("news/feed.xml")).toContain(
      "<link>http://127.0.0.1:5002/news/</link>",
    );
  });

  it("should put every URL under siteUrl's path, keeping files where they are", async () => {
    const space = await workspace();
    const { result, read } = await build(
      space,
      "https://lvl99.github.io/edaha.md",
    );
    // Files are written at the same paths as for a website at a domain's root
    expect(result.files).toContain("news/first/index.html");
    expect(result.files).toContain("news/feed.xml");
    const page = await read("news/first/index.html");
    expect(page).toContain('href="/edaha.md/base.css"');
    expect(page).toContain('src="/edaha.md/news/first/thumb.png"');
    expect(page).toContain('href="/edaha.md/news/tags/news/"');
    expect(page).toContain('href="/edaha.md/news/first/guide.pdf"');
    const list = await read("news/index.html");
    expect(list).toContain('href="/edaha.md/news/first/"');
    const feed = await read("news/feed.xml");
    expect(feed).toContain(
      "<link>https://lvl99.github.io/edaha.md/news/</link>",
    );
    expect(feed).toContain(
      "<link>https://lvl99.github.io/edaha.md/news/first/</link>",
    );
    expect(feed).toContain(
      // Excerpts are escaped in the feed
      "src=&quot;https://lvl99.github.io/edaha.md/news/first/thumb.png&quot;",
    );
  });

  it("should build nothing when there are no articles", async () => {
    const root = await mkdtemp(join(tmpdir(), "edaha-empty-"));
    const siteDir = join(root, "my-site");
    await mkdir(siteDir);
    await cp(
      join(FIXTURE, "edahaconfig.yml"),
      join(siteDir, "edahaconfig.yml"),
    );
    const { result } = await build({ root, siteDir }, "https://example.com");
    // Only the theme's static files
    expect(result.files).toEqual(["base.css"]);

    // And with a theme without static files, nothing at all
    const theme = join(root, "theme");
    await cp(join(THEME_DIR, "templates"), join(theme, "templates"), {
      recursive: true,
    });
    const bare = await buildSite({
      siteDir,
      themeDir: theme,
      siteUrl: "https://example.com",
      logger: { warn: vi.fn() },
    });
    expect(bare.files).toEqual([]);
  });

  it("should read articles from the articlesDir folder, with a config file named in options", async () => {
    const space = await workspace();
    await rename(
      join(space.siteDir, "articles"),
      join(space.siteDir, "content"),
    );
    // Articles with yml and json headers too
    const content = join(space.siteDir, "content");
    const about = join(content, "page/about-us/article.md");
    await writeFile(
      about,
      (await readFile(about, "utf8")).replace("<!--yaml", "<!--yml"),
    );
    const hidden = join(content, "article/hidden/article.md");
    await writeFile(
      hidden,
      (await readFile(hidden, "utf8")).replace(
        /^<!--yaml\n([\s\S]*?)-->/,
        (_, header: string) =>
          `<!--json\n${JSON.stringify(parse(header))}\n-->`,
      ),
    );
    const settings = parse(
      await readFile(join(FIXTURE, "edahaconfig.yml"), "utf8"),
    ) as Record<string, unknown>;
    await rm(join(space.siteDir, "edahaconfig.yml"));
    const configFile = join(space.siteDir, "settings.json");
    await writeFile(
      configFile,
      JSON.stringify({ ...settings, articlesDir: "content" }),
    );
    const logger = { warn: vi.fn() };
    const result = await buildSite({
      configFile,
      siteUrl: "https://example.com",
      logger,
      fetch: vi.fn(() => Promise.reject(new Error("offline"))),
    });
    expect(result.articles).toHaveLength(4);
    expect(logger.warn).toHaveBeenCalledWith(
      'content/page: type "page" is not in settings.json; using the default settings',
    );
    // Article config headers are never written into built files
    for (const file of result.files)
      expect(
        await readFile(join(result.outputDir, file), "utf8"),
        file,
      ).not.toMatch(/<!--(yaml|yml|json)/);

    await writeFile(
      configFile,
      JSON.stringify({
        ...settings,
        articlesDir: "content",
        outputDir: "content/out",
      }),
    );
    await expect(buildSite({ configFile, logger })).rejects.toThrow(
      'settings.json: "outputDir" must be apart from content, templates, static, files, got "content/out"',
    );
  });

  it("should render embeds with the config file's plugins, then the given ones, adding what pages need once", async () => {
    const space = await workspace();
    const settings = parse(
      await readFile(join(FIXTURE, "edahaconfig.yml"), "utf8"),
    ) as Record<string, unknown>;
    await rm(join(space.siteDir, "edahaconfig.yml"));
    await writeFile(
      join(space.siteDir, "edaha.config.mjs"),
      `export default {
  ...${JSON.stringify(settings)},
  plugins: [
    {
      key: "media",
      name: "Media",
      options: {
        size: { type: "string", $edahaField: { text: true, defaultValue: "small" } },
      },
      build: {
        render: async (content, { state, options }) => {
          state.renders = [...(state.renders ?? []), content];
          return \`<iframe src="\${content}" class="\${options.size}"></iframe>\`;
        },
        renderHead: async ({ state, options }) => \`<meta name="media" content="\${state.renders.join(" ")}" data-sizes="\${options.map((o) => o.size).join(" ")}">\`,
        renderFoot: async () => '<script src="/media.js"></script>',
      },
    },
  ],
};
`,
    );
    await writeArticle(
      space,
      "article/embeds",
      `<!--yaml\ndate: 2026-10-19T09:54:00Z\n-->\n# Embeds\n\nIntro <!-- embed:media -->https://media.example.com/v/1<!-- /embed:media -->\n\n<!-- readmore -->\n\n<!-- embed:quote -->Hello<!-- /embed:quote -->\n\n<!-- embed:quote -->Bad<!-- /embed:quote -->\n\nAfter the bad quote\n\n<!-- embed:media -->\n<!--yaml\nsize: large\n-->\nhttps://media.example.com/v/2\n<!-- /embed:media -->\n`,
    );
    await writeSiteFile(
      space,
      "templates/article/single.json.njk",
      '{"body": {{ article.bodyHtml | json }}, "head": "{% embedHead %}"}',
    );
    const quote = {
      key: "quote",
      name: "Quote",
      validate: (text: string) => text !== "Bad",
      build: { render: async (text: string) => `<q>${text}</q>` },
    };
    // A given plugin with the config file's key is left out
    const media = {
      ...quote,
      key: "media",
      build: { render: async () => "<p>Not used</p>" },
    };
    const logger = { warn: vi.fn() };
    const result = await buildSite({
      siteDir: space.siteDir,
      siteUrl: "https://example.com",
      logger,
      plugins: [quote, media],
    });
    const read = (file: string) =>
      readFile(join(result.outputDir, file), "utf8");
    const page = await read("news/embeds/index.html");
    // With their options, and the defaults of those not set
    expect(page).toContain(
      '<iframe src="https://media.example.com/v/1" class="small">',
    );
    expect(page).toContain(
      '<iframe src="https://media.example.com/v/2" class="large">',
    );
    expect(page).toContain("<q>Hello</q>");
    // A block that isn't valid is left out, with a warning, and the rest of the article is built
    expect(page).not.toContain("Bad");
    expect(page).toContain("After the bad quote");
    expect(logger.warn).toHaveBeenCalledWith(
      "articles/article/embeds: Quote embed isn't valid (The content isn't a valid Quote); left out",
    );
    expect(page).not.toContain("Not used");
    // Once per page, with the page's state and every block's options, before </head> and </body>
    expect(page).toMatch(
      /<meta name="media" content="https:\/\/media.example.com\/v\/1 https:\/\/media.example.com\/v\/2" data-sizes="small large">\s*<\/head>/,
    );
    expect(page.match(/media\.js/g)).toHaveLength(1);
    expect(page).toMatch(/<script src="\/media.js"><\/script>\s*<\/body>/);
    // The list shows the excerpt, which has the first embed only
    const list = await read("news/index.html");
    expect(list).toContain(
      '<meta name="media" content="https://media.example.com/v/1" data-sizes="small">',
    );
    expect(list).toContain('<script src="/media.js">');
    // Pages without embeds, and feeds, get nothing
    expect(await read("news/second/index.html")).not.toContain("media.js");
    const feed = await read("news/feed.xml");
    expect(feed).not.toContain("media.js");
    // Feeds' descriptions have the excerpt's embeds, escaped
    expect(feed).toContain(
      "&lt;iframe src=&quot;https://media.example.com/v/1&quot; class=&quot;small&quot;&gt;",
    );
    // JSON files have embeds as JSON text, and no head or foot HTML
    const json = JSON.parse(await read("news/embeds/index.json")) as {
      body: string;
      head: string;
    };
    expect(json.body).toContain(
      '<iframe src="https://media.example.com/v/2" class="large"></iframe>',
    );
    expect(json.head).toBe("");
  });

  it("should reject invalid type and article folder names", async () => {
    const reserved = await workspace();
    await cp(
      join(reserved.siteDir, "articles/page"),
      join(reserved.siteDir, "articles/tags"),
      { recursive: true },
    );
    await expect(build(reserved, "https://example.com")).rejects.toThrow(
      "articles/tags: article types must be lowercase kebab-case and not tags or authors",
    );

    const badSlug = await workspace();
    await cp(
      join(badSlug.siteDir, "articles/page/about-us"),
      join(badSlug.siteDir, "articles/page/About Us"),
      {
        recursive: true,
      },
    );
    await expect(build(badSlug, "https://example.com")).rejects.toThrow(
      "articles/page/About Us: folder names must be lowercase kebab-case",
    );
  });

  it("should use the global fetch and console by default", async () => {
    const space = await workspace();
    await writeFile(
      join(space.siteDir, "articles/article/first/article.md"),
      "<!--yaml\ndate: 2026-10-19\n-->\n# Only",
    );
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const result = await buildSite({
      siteDir: space.siteDir,
      siteUrl: "https://example.com",
    });
    expect(result.articles.find((a) => a.slug === "first")?.title).toBe("Only");
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("buildSite custom metadata", () => {
  it("uses an environment field in generated metadata without writing it to the article", async () => {
    const space = await workspace();
    vi.stubEnv("EDAHA_TEST_LABEL", "from-env");
    try {
      await writeSiteFile(
        space,
        "edahaconfig.yml",
        `${await readFile(join(FIXTURE, "edahaconfig.yml"), "utf8")}\nmetadata:\n  label:\n    type: string\n    $edahaField: { text: true, env: EDAHA_TEST_LABEL }\n`,
      );
      await writeArticle(
        space,
        "page/env",
        "<!--yaml\ndate: 2026-10-19\n-->\n# Env",
      );
      await writeSiteFile(
        space,
        "templates/page/single.njk",
        "{{ article.meta.label }}",
      );
      const { read } = await build(space);
      expect(await read("page/env/index.html")).toContain("from-env");
      expect(
        await readFile(
          join(space.siteDir, "articles/page/env/article.md"),
          "utf8",
        ),
      ).not.toContain("from-env");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("should give templates the valid values of the type's fields, warning about problems", async () => {
    const space = await workspace();
    // Pages use "featured" and "rating", not "credit"
    await writeSiteFile(
      space,
      "edahaconfig.yml",
      [
        await readFile(join(FIXTURE, "edahaconfig.yml"), "utf8"),
        "  page:",
        "    metadata: [featured, rating]",
        "metadata:",
        "  featured:",
        "    type: string",
        "    $edahaField:",
        "      file: true",
        "  rating:",
        "    type: number",
        "    maximum: 10",
        "    $edahaField:",
        "      number: true",
        "  credit:",
        "    type: string",
        "    $edahaField:",
        "      text: true",
        "",
      ].join("\n"),
    );
    await writeArticle(
      space,
      "page/meta",
      "<!--yaml\ndate: 2026-10-19\nfeatured: hero.png\nrating: 11\ncredit: Me\noops: true\n-->\n# Meta",
    );
    await writeSiteFile(
      space,
      "templates/page/single.njk",
      "{{ article.meta | dump | safe }}",
    );
    const { read, logger } = await build(space);
    expect(JSON.parse(await read("page/meta/index.html"))).toEqual({
      featured: "/page/meta/hero.png",
    });
    expect(logger.warn.mock.calls.map(([message]) => message)).toEqual(
      expect.arrayContaining([
        'articles/page/meta: "rating" must be at most 10',
        'articles/page/meta: "credit" isn\'t used by Pages',
        'articles/page/meta: "oops" isn\'t a known setting',
      ]),
    );
  });
});

describe("buildSite authors", () => {
  it("should use the type's default author, and leave articles without one out of author lists", async () => {
    const space = await workspace();
    // Pages have no author by default; one page names its own
    await configurePages(space, "    author: false\n");
    await writeArticle(
      space,
      "page/anon",
      "<!--yaml\ndate: 2026-10-19\n-->\n# Anon",
    );
    await writeArticle(
      space,
      "page/signed",
      "<!--yaml\ndate: 2026-10-19\nauthor: Zoë\n-->\n# Signed",
    );
    // A news article without an author, which can't have one
    await writeArticle(
      space,
      "article/nobody",
      "<!--yaml\ndate: 2026-10-19\nauthor: false\n-->\n# Nobody",
    );
    const { read, result } = await build(space, "https://example.com");
    // The article page shows no author (the theme's page template never does)
    expect(await read("news/nobody/index.html")).not.toContain(
      "<dt>Author</dt>",
    );
    expect(await read("news/first/index.html")).toContain("<dt>Author</dt>");
    expect(result.files).toContain("page/authors/zoe/index.html");
    // Without an author, articles are in no author's list
    expect(
      result.files.filter((file) => file.startsWith("page/authors/")),
    ).toEqual(["page/authors/zoe/feed.xml", "page/authors/zoe/index.html"]);
  });
});

describe("foundOn", () => {
  it("should name the first page and count the others", () => {
    expect(foundOn(["/a/"])).toBe("on /a/");
    expect(foundOn(["/a/", "/b/"])).toBe("on /a/ and 1 other page");
    expect(foundOn(["/a/", "/b/", "/c/"])).toBe("on /a/ and 2 other pages");
  });
});

describe("buildSite dry run", () => {
  it("should render every page without writing anything, collecting each template's render problems once", async () => {
    const space = await workspace();
    await writeSiteFile(
      space,
      "templates/partials/broken.njk",
      "Fine\n  {{ nope() }}",
    );
    await writeSiteFile(
      space,
      "templates/article/single.njk",
      '{% include "partials/broken.njk" %}',
    );
    await writeSiteFile(
      space,
      "templates/article/list.json.njk",
      "{{ list.name | json }}",
    );
    // An output folder already there is left as it is
    const outputDir = join(space.siteDir, "build");
    await mkdir(outputDir, { recursive: true });
    await writeFile(join(outputDir, "keep.txt"), "kept");
    const options = {
      siteDir: space.siteDir,
      siteUrl: "https://example.com",
      logger: { warn: vi.fn() },
      fetch: vi.fn() as unknown as typeof globalThis.fetch,
    };
    const result = await buildSite({ ...options, dryRun: true });
    expect(await readdir(outputDir)).toEqual(["keep.txt"]);
    expect(result.files).toContain("news/index.json");
    expect(result.files).toContain("news/first/index.html");
    expect(result.problems).toEqual([
      {
        file: join(space.siteDir, "templates/partials/broken.njk"),
        line: 2,
        column: 10,
        message:
          "Unable to call `nope`, which is undefined or falsey (on /news/first/ and 2 other pages)",
      },
    ]);
    // Building stops at it
    await expect(buildSite(options)).rejects.toThrow("Unable to call `nope`");
  });

  it("should give no problems for templates that render", async () => {
    const space = await workspace();
    const result = await buildSite({
      siteDir: space.siteDir,
      siteUrl: "https://example.com",
      logger: { warn: vi.fn() },
      fetch: vi.fn() as unknown as typeof globalThis.fetch,
      dryRun: true,
    });
    expect(result.problems).toEqual([]);
    // Pages are listed, but static and shared files aren't copied
    expect(result.files).not.toContain("base.css");
  });
});
