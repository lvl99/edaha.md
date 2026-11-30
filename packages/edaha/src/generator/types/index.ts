// Data given to the Nunjucks templates (see the Templating docs).
// All URLs are root-relative paths on the website (e.g. "/news/article/hello/"), except `site.url` and
// absolute URLs given in an article's config.
import type { EmbedPageParts } from "../../embeds/types/index.ts";
import type { ArticleTypeConfig, GenerateConfig } from "../config/index.ts";

/** Website data */
export interface TemplateDataSite {
  /** The name of the website */
  name: string;
  /** The website description */
  description: string;
  /** The website's absolute URL, without a trailing slash, e.g. "https://example.com" */
  url: string;
  /**
   * The URL path the website lives under: `url`'s path without a trailing slash, e.g. "/edaha.md", or "" at a domain's
   * root. Every URL in the template data already starts with it; use it for the site's static files, e.g.
   * `{{ site.baseUrl }}/base.css`.
   */
  baseUrl: string;
  /** The URL of the site's home: "/", or its `path` setting's folder, e.g. "/docs/" (after `baseUrl`) */
  path: string;
  /** Article type settings (configured types, plus any other types articles use) */
  types: Record<string, TemplateDataArticleType>;
  /** The shared files folder: where its files are on the website */
  files: TemplateDataFiles;
  /**
   * The author of articles that don't name one (unless their type has its own): the config file's `author`, the
   * website's name without one, or undefined when it is `false`
   */
  author?:
    | { name: string; email?: string | undefined; url?: string | undefined }
    | undefined;
}

/** Where the shared files folder's files are on the website */
export interface TemplateDataFiles {
  /**
   * The URL to put before a shared file's path in its folder: the config's `files.url` when they are hosted elsewhere
   * (e.g. "https://static.example.com/"), otherwise `path`. E.g. `{{ site.files.url }}logo.png`.
   */
  url: string;
  /** The website path articles use for shared files, e.g. "/files/" (after `site.baseUrl`) */
  path: string;
}

/** What is built for an article type */
export type TemplateDataArticleTypeGenerationConfig = GenerateConfig;

/** An article type's settings */
export interface TemplateDataArticleType extends ArticleTypeConfig {
  /** The URL of the type's front page (its list or index article), e.g. "/news/" */
  url: string;
}

/** An article's author */
export interface TemplateDataAuthor {
  /** The author's name */
  name: string;
  /** The author's name converted to a slug */
  slug: string;
  /** The author's email address */
  email?: string | undefined;
  /** The author's homepage URL */
  url?: string | undefined;
  /** The URL to the author's list of articles */
  listUrl: string;
}

/** A tag on an article */
export interface TemplateDataTag {
  /** The tag's name */
  name: string;
  /** The tag's name converted to a slug */
  slug: string;
  /** The URL to the tag's list of articles */
  url: string;
}

/** A downloadable attachment on an article */
export interface TemplateDataAttachment {
  /** The attachment's name */
  name: string;
  /** The attachment's thumbnail URL */
  thumbnail?: string | undefined;
  /** The attachment's download URL */
  url: string;
  /** The attachment's mime type */
  mimeType: string;
  /** The attachment's file size in bytes (only for files in the article's subfolder) */
  size?: number | undefined;
  /** The attachment's file size in a human-readable form, e.g. "200 KB", "2.5 MB" */
  sizeRelative?: string | undefined;
}

/** Another file a page is output as, beside its HTML page, e.g. its JSON (see the Templating docs' output file types) */
export interface TemplateDataAlternate {
  /** The file's extension, e.g. "json" */
  extension: string;
  /** The file's MIME type, e.g. "application/json" ("application/rss+xml" for XML feeds) */
  type: string;
  /** The file's URL, e.g. "/news/hello/index.json" */
  url: string;
}

/** Article status: published articles are listed, unlisted ones only get their own page, drafts are not built */
export type ArticleStatus = "published" | "draft" | "unlisted";

/** An embed block included in an article's Markdown */
export interface TemplateDataArticleEmbed {
  /** The embed plugin key */
  key: string;
  /** The complete embed block as written in article Markdown */
  raw: string;
  /** The embed block's content */
  content: string;
  /** The configured embed options */
  options: undefined | Record<string, unknown>;
}

/** A rendered article */
export interface TemplateDataArticle {
  /** The article type */
  type: string;
  /** The article status (drafts are never rendered) */
  status: Exclude<ArticleStatus, "draft">;
  /** The article date (ISO 8601) */
  date: string;
  /** The article slug (i.e. the name of the article's subfolder) */
  slug: string;
  /** The template the article is rendered with, e.g. "single" */
  template: string;
  /** The article URL */
  url: string;
  /** The article title */
  title: string;
  /** The article's author: its own, its type's or the website's default, or undefined for none */
  author?: TemplateDataAuthor | undefined;
  /** The article thumbnail URL */
  thumbnail?: string | undefined;
  /** The article tags */
  tags: TemplateDataTag[];
  /** The article excerpt (in markdown) */
  excerpt: string;
  /** The article excerpt (in plaintext, stripped of any formatting) */
  excerptText: string;
  /** The article excerpt (in HTML) */
  excerptHtml: string;
  /** The article body (in markdown) */
  body: string;
  /** The article body (in plaintext, stripped of any formatting) */
  bodyText: string;
  /** The article body (in HTML) */
  bodyHtml: string;
  /** Article attachments */
  attachments: TemplateDataAttachment[];
  /** Embed blocks included in the article */
  embeds?: TemplateDataArticleEmbed[];
  /**
   * The article page's other outputs than HTML, e.g. its `index.json` from an `article/single.json.njk` template. Empty
   * in the editor's previews.
   */
  alternates: TemplateDataAlternate[];
  /**
   * The article's custom metadata (see the config file's `metadata`): the valid values of the fields its type uses, by
   * key, with file fields as paths on the website
   */
  meta: Record<string, unknown>;
}

/** One page of a paginated list */
export interface TemplateDataPaginationPage {
  /** The page index (1, 2, ...) */
  index: number;
  /** The page URL, e.g. "/news/" for the first page, "/news/2" for the second */
  url: string;
  /** If the page is the current page or not */
  isCurrent: boolean;
}

/** Pagination of a list */
export interface TemplateDataPagination {
  /** The list of pages of articles */
  pages: TemplateDataPaginationPage[];
  /** The current page data */
  page: TemplateDataPaginationPage;
  /** The previous page data (only if not on first page) */
  prevPage: TemplateDataPaginationPage | undefined;
  /** The next page data (only if not on last page) */
  nextPage: TemplateDataPaginationPage | undefined;
}

/** What a list groups articles by */
export type ListKind = "type" | "tag" | "author";

/** A paginated list of articles */
export interface TemplateDataList {
  /** The list's name (the article type's plural label, the tag or the author name) */
  name: string;
  /** The slug of the article type/tag/author that was used for the list */
  slug: string;
  /** The article type the list belongs to */
  type: string;
  /** What the list groups articles by */
  kind: ListKind;
  /** The URL of the list's first page */
  url: string;
  /** The URL of the list's RSS feed */
  feedUrl: string;
  /** Whether the list has an RSS feed */
  hasFeed: boolean;
  /** The list's feeds, one per feed template output (e.g. `feed.xml` and `feed.json`), or none without a feed */
  feeds: TemplateDataAlternate[];
  /** The current page's other outputs than HTML, e.g. `2.json` from an `article/list.json.njk` template */
  alternates: TemplateDataAlternate[];
  /** The articles on the current page */
  articles: TemplateDataArticle[];
  /** The list's paginated pages */
  pagination: TemplateDataPagination;
}

/** Everything given to a template */
export interface TemplateData {
  /** Website data, always provided */
  site: TemplateDataSite;
  /** The page's article type, e.g. "news": the article's or the list's */
  type: string;
  /** Whether the page is an article's page (index articles and editor previews included) */
  isArticle: boolean;
  /** Whether the page is a list's page or feed */
  isList: boolean;
  /** List data, provided when rendering list and feed templates, and index articles (the first page of their type's list) */
  list?: TemplateDataList;
  /** Article data, only provided when rendering single templates */
  article?: TemplateDataArticle;
  /**
   * HTML the page's embeds need once, output by the `{% embedHead %}` and `{% embedFoot %}` tags. Not provided for
   * feeds.
   */
  embeds?: EmbedPageParts | undefined;
}

/** Where build warnings go */
export interface Logger {
  /** Report a problem that doesn't stop the build */
  warn(message: string): void;
}
