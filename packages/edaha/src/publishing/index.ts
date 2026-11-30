import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import mime from "mime-types";
import type { BuildResult } from "../generator/build/index.ts";
import type {
  TemplateDataArticle,
  TemplateDataList,
} from "../generator/types/index.ts";
import type {
  PublishFile,
  PublisherPlugin,
  PublishRunContext,
  PublishRunItem,
  PublishRunItemError,
} from "./types.ts";

export type * from "./types.ts";

/** Whether a value has the shape of a publisher plugin */
export const isPublisherPlugin = (value: unknown): value is PublisherPlugin => {
  if (!value || typeof value !== "object") return false;
  const plugin = value as Record<string, unknown>;
  const publish =
    plugin.publish && typeof plugin.publish === "object"
      ? (plugin.publish as Record<string, unknown>)
      : undefined;
  return (
    typeof plugin.name === "string" &&
    plugin.name.trim() !== "" &&
    !!plugin.options &&
    typeof plugin.options === "object" &&
    !Array.isArray(plugin.options) &&
    !!publish &&
    ["beforeAll", "item", "catch", "finally"].every(
      (name) =>
        publish[name] === undefined || typeof publish[name] === "function",
    )
  );
};

/** Validate a list of publisher plugins, requiring a unique name */
export const checkPublisherPlugins = (
  plugins: unknown[],
): PublisherPlugin[] => {
  const names = new Set<string>();
  return plugins.map((plugin) => {
    if (!isPublisherPlugin(plugin))
      throw new Error(
        `"publishers" must contain publisher plugins ({ name, options, publish }), got ${JSON.stringify(plugin) ?? String(plugin)}`,
      );
    if (names.has(plugin.name))
      throw new Error(
        `"publishers" has more than one plugin named "${plugin.name}"`,
      );
    names.add(plugin.name);
    return plugin;
  });
};

/** Read a file as a publishing item with size, MIME type and SHA256 digest */
export const publishFile = async (
  outputDir: string,
  name: string,
): Promise<PublishFile> => {
  const path = join(outputDir, name);
  const content = await readFile(path);
  return {
    name: basename(name),
    path: name,
    size: (await stat(path)).size,
    mimeType: mime.lookup(name) || "application/octet-stream",
    content,
    contentDigest: createHash("sha256").update(content).digest("hex"),
  };
};

/** Create publish run items for a complete build */
export const buildPublishItems = async (
  result: BuildResult,
  articles: readonly TemplateDataArticle[] = [],
  lists: readonly TemplateDataList[] = [],
): Promise<PublishRunItem[]> => {
  const items: PublishRunItem[] = [];
  const articleFiles = new Set<string>();
  for (const article of articles) {
    for (const fileName of result.files)
      if (fileName === `${article.url.replace(/^\/|\/$/g, "")}/index.html`) {
        articleFiles.add(fileName);
        const file = await publishFile(result.outputDir, fileName);
        items.push({
          kind: "article",
          file,
          article: {
            ...article,
            alternates: await Promise.all(
              article.alternates.map(async (alternate) => {
                const path = alternate.url.replace(/^\/|\/$/g, "");
                const alternateFile = await publishFile(
                  result.outputDir,
                  path,
                ).catch(() => ({
                  ...file,
                  path,
                  name: basename(path),
                }));
                return { ...alternate, file: alternateFile };
              }),
            ),
          },
        });
      }
  }
  for (const list of lists)
    for (const fileName of result.files) {
      const base = list.url.replace(/^\/|\/$/g, "");
      const listFile =
        fileName === (base ? `${base}/index.html` : "index.html") ||
        fileName === (base ? `${base}/feed.xml` : "feed.xml") ||
        fileName === (base ? `${base}/feed.json` : "feed.json") ||
        (base !== "" &&
          /^index\.[a-z0-9]+$/.test(fileName.split("/").at(-1) ?? "") &&
          fileName.startsWith(`${base}/`));
      if (listFile && !articleFiles.has(fileName)) {
        const file = await publishFile(result.outputDir, fileName);
        items.push({
          kind: "list",
          file,
          list: {
            ...list,
            alternates: [],
            feeds: [],
          },
        });
      }
    }
  const classified = new Set(items.map((item) => item.file.path));
  for (const fileName of result.files)
    if (!classified.has(fileName))
      items.push({
        kind: "asset",
        file: await publishFile(result.outputDir, fileName),
      });
  return items;
};

/** Resolve an environment reference without exposing its value in config data */
export const resolvePublisherSecret = (
  value: unknown,
  env: Record<string, string | undefined>,
): unknown => {
  if (
    value &&
    typeof value === "object" &&
    "env" in value &&
    typeof (value as { env?: unknown }).env === "string"
  ) {
    const name = (value as { env: string }).env;
    const resolved = env[name];
    if (resolved === undefined)
      throw new Error(`Environment variable "${name}" is not set`);
    return resolved;
  }
  return value;
};

/** Run one publisher against a build/save/delete item set */
export const runPublisher = async (
  plugin: PublisherPlugin,
  items: readonly PublishRunItem[],
  context: PublishRunContext,
  onItem?: (progress: {
    item: PublishRunItem;
    status: "completed" | "skipped" | "errored";
    error?: Error;
    elapsedMs: number;
  }) => void,
): Promise<PublishRunContext> => {
  context.status = "running";
  context.errors = [];
  context.endTime = undefined;
  try {
    await plugin.publish.beforeAll?.(items, context);
    for (const item of items) {
      const startTime = Date.now();
      try {
        const result = await plugin.publish.item?.(item, context);
        onItem?.({
          item,
          status: result === false ? "skipped" : "completed",
          elapsedMs: Date.now() - startTime,
        });
      } catch (error) {
        const publishedError: PublishRunItemError = {
          timestamp: new Date(),
          error: error as Error,
          item,
        };
        context.errors.push(publishedError);
        onItem?.({
          item,
          status: "errored",
          error: publishedError.error,
          elapsedMs: Date.now() - startTime,
        });
        await plugin.publish.catch?.(publishedError, context);
      }
    }
  } catch (error) {
    context.errors.push({
      timestamp: new Date(),
      error: error as Error,
    });
  } finally {
    try {
      await plugin.publish.finally?.(context);
    } catch (error) {
      context.errors.push({
        timestamp: new Date(),
        error: error as Error,
      });
    }
  }
  context.status = context.errors.length ? "errored" : "completed";
  context.endTime = new Date();
  return context;
};
