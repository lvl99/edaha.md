import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import mime from "mime-types";
import {
  resolveFields,
  withFieldEnvironment,
} from "../generator/fields/index.ts";
import type { BuildResult, ExcludeFile } from "../generator/build/index.ts";
import type { MetadataSchema } from "../generator/metadata/index.ts";
import type {
  TemplateDataArticle,
  TemplateDataList,
} from "../generator/types/index.ts";
import type {
  PublishFile,
  PublishOutputTargetConfig,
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
    (plugin.packageName === undefined ||
      (typeof plugin.packageName === "string" &&
        plugin.packageName.trim() !== "")) &&
    !!plugin.options &&
    typeof plugin.options === "object" &&
    !Array.isArray(plugin.options) &&
    !!publish &&
    (publish.deferItemCompletion === undefined ||
      typeof publish.deferItemCompletion === "boolean") &&
    (publish.concurrency === undefined ||
      typeof publish.concurrency === "function" ||
      (typeof publish.concurrency === "number" &&
        Number.isSafeInteger(publish.concurrency) &&
        publish.concurrency > 0)) &&
    ["beforeAll", "item", "catch", "finally"].every(
      (name) =>
        publish[name] === undefined || typeof publish[name] === "function",
    )
  );
};

/** Whether a publisher matches a configured package name */
export const publisherPluginMatches = (
  plugin: PublisherPlugin,
  identifier: string,
): boolean => plugin.packageName === identifier;

/** Validate publisher plugins, requiring unique display and package names */
export const checkPublisherPlugins = (
  plugins: unknown[],
): PublisherPlugin[] => {
  const names = new Set<string>();
  const identifiers = new Set<string>();
  return plugins.map((plugin) => {
    if (!isPublisherPlugin(plugin))
      throw new Error(
        `"publishers" must contain publisher plugins ({ name, options, publish }), got ${JSON.stringify(plugin) ?? String(plugin)}`,
      );
    if (names.has(plugin.name))
      throw new Error(
        `"publishers" has more than one plugin named "${plugin.name}"`,
      );
    if (plugin.packageName !== undefined) {
      if (identifiers.has(plugin.packageName))
        throw new Error(
          `"publishers" has more than one plugin identified by "${plugin.packageName}"`,
        );
      identifiers.add(plugin.packageName);
    }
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
  excludeFile?: ExcludeFile,
): Promise<PublishRunItem[]> => {
  const items: PublishRunItem[] = [];
  const articleFiles = new Set<string>();
  const files = result.files.filter(
    (file) => !excludeFile?.(join(result.outputDir, file)),
  );
  for (const article of articles) {
    for (const fileName of files)
      if (fileName === `${article.url.replace(/^\/|\/$/g, "")}/index.html`) {
        if (excludeFile?.(join(result.outputDir, fileName))) continue;
        articleFiles.add(fileName);
        const file = await publishFile(result.outputDir, fileName);
        items.push({
          kind: "article",
          file,
          article: {
            ...article,
            alternates: await Promise.all(
              article.alternates
                .filter(
                  (alternate) =>
                    !excludeFile?.(
                      join(
                        result.outputDir,
                        alternate.url.replace(/^\/|\/$/g, ""),
                      ),
                    ),
                )
                .map(async (alternate) => {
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
    for (const fileName of files) {
      const base = list.url.replace(/^\/|\/$/g, "");
      const listFile =
        fileName === (base ? `${base}/index.html` : "index.html") ||
        fileName === (base ? `${base}/feed.xml` : "feed.xml") ||
        fileName === (base ? `${base}/feed.json` : "feed.json") ||
        (base !== "" &&
          /^index\.[a-z0-9]+$/.test(fileName.split("/").at(-1) ?? "") &&
          fileName.startsWith(`${base}/`));
      if (listFile && !articleFiles.has(fileName)) {
        if (excludeFile?.(join(result.outputDir, fileName))) continue;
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
  for (const fileName of files)
    if (
      !classified.has(fileName) &&
      !excludeFile?.(join(result.outputDir, fileName))
    )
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

/** Check sensitive options are configured only through environment references */
export const validatePublisherConfig = (
  plugin: PublisherPlugin,
  config: PublishOutputTargetConfig,
): void => {
  const check = (
    schema: MetadataSchema,
    value: unknown,
    path: string,
  ): void => {
    const field = schema.$edahaField;
    if (field?.sensitive === true) {
      if (schema.type !== "string")
        throw new Error(
          `Sensitive publisher option "${path}" must be a string field`,
        );
      if (field.defaultValue !== undefined || schema.default !== undefined)
        throw new Error(
          `Sensitive publisher option "${path}" cannot have a literal default`,
        );
      if (value !== undefined) {
        const reference =
          value && typeof value === "object" && !Array.isArray(value)
            ? (value as Record<string, unknown>)
            : undefined;
        if (
          !reference ||
          Object.keys(reference).length !== 1 ||
          typeof reference.env !== "string" ||
          !reference.env.trim()
        )
          throw new Error(
            `Sensitive publisher option "${path}" must use an environment variable reference`,
          );
      }
      return;
    }
    const object =
      value && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : undefined;
    for (const [key, child] of Object.entries(schema.properties ?? {}))
      check(child, object?.[key], `${path}.${key}`);
    const items = schema.items;
    if (items) {
      if (Array.isArray(value) && value.length)
        value.forEach((item, index) => check(items, item, `${path}[${index}]`));
      else check(items, undefined, `${path}[]`);
    }
    if (schema.default !== undefined)
      check({ ...schema, default: undefined }, schema.default, path);
  };
  for (const [key, schema] of Object.entries(plugin.options))
    check(schema, config[key], key);
};

/** Resolve publisher option environment references and schema defaults */
export const resolvePublisherConfig = (
  plugin: PublisherPlugin,
  config: PublishOutputTargetConfig,
  env: Record<string, string | undefined>,
): PublishOutputTargetConfig => {
  validatePublisherConfig(plugin, config);
  const resolveValue = (value: unknown, schema?: MetadataSchema): unknown => {
    if (schema?.$edahaField?.sensitive === true)
      return resolvePublisherSecret(value, env);
    if (Array.isArray(value) && schema?.items)
      return value.map((item) => resolveValue(item, schema.items));
    if (value && typeof value === "object" && !Array.isArray(value)) {
      if (schema?.properties)
        return Object.fromEntries(
          Object.entries(value).map(([key, child]) => [
            key,
            resolveValue(child, schema.properties?.[key]),
          ]),
        );
      return resolvePublisherSecret(value, env);
    }
    return value;
  };
  const values = Object.fromEntries(
    Object.entries(config).map(([key, value]) => [
      key,
      resolveValue(value, plugin.options[key]),
    ]),
  );
  return {
    ...resolveFields(withFieldEnvironment(plugin.options, env, true), values)
      .values,
    plugin: config.plugin,
  };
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
    const configuredConcurrency =
      typeof plugin.publish.concurrency === "function"
        ? plugin.publish.concurrency(context)
        : (plugin.publish.concurrency ?? 1);
    if (
      !Number.isSafeInteger(configuredConcurrency) ||
      configuredConcurrency < 1
    )
      throw new Error("Publisher concurrency must be a positive integer");
    const concurrency = context.kind === "delete" ? 1 : configuredConcurrency;
    const workerCount = Math.min(concurrency, items.length);
    await plugin.publish.beforeAll?.(items, context, workerCount);
    let next = 0;
    let stopped = false;
    let stopError: unknown;
    /** Process items on one worker until the queue is empty or aborted */
    const work = async (workerIndex: number): Promise<void> => {
      while (!stopped && next < items.length) {
        const item = items[next++] as PublishRunItem;
        const startTime = Date.now();
        try {
          const result = await plugin.publish.item?.(
            item,
            context,
            workerIndex,
          );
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
          try {
            onItem?.({
              item,
              status: "errored",
              error: publishedError.error,
              elapsedMs: Date.now() - startTime,
            });
            await plugin.publish.catch?.(publishedError, context);
          } catch (error) {
            if (!stopped) {
              stopped = true;
              stopError = error;
            }
          }
        }
      }
    };
    await Promise.all(
      Array.from({ length: workerCount }, (_, index) => work(index)),
    );
    if (stopped) throw stopError;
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
