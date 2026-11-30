import { readFileSync } from "node:fs";
import { config as loadDotenv } from "dotenv";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { buildSite } from "../generator/build/index.ts";
import {
  checkSite,
  formatProblem,
  type CheckOptions,
  type TemplateProblem,
} from "../generator/check/index.ts";
import type { BuildOptions, BuildResult } from "../generator/build/index.ts";
import { loadSiteConfig } from "../generator/configFile/index.ts";
import {
  buildPublishItems,
  publisherPluginMatches,
  resolvePublisherConfig,
  runPublisher,
  type PublishRunContext,
  type PublishRunItem,
  type PublishOutputTargetConfig,
} from "../publishing/index.ts";

/** The package with the article editor, which `edaha editor` loads when it is installed */
export const EDITOR_PACKAGE = "@lvl99dotcom/edaha-editor";

/** The editor's default port */
export const EDITOR_PORT = 5180;

/** What `edaha editor` passes to the editor package's `startEditor` */
export interface EditorOptions {
  /** The folder to look for a config file in */
  siteDir: string;
  /** The config file, if one was named */
  configFile?: string | undefined;
  /** The port to listen on */
  port: number;
}

/** A running editor, as the editor package's `startEditor` gives it */
export interface RunningEditor {
  /** The editor's address, e.g. "http://127.0.0.1:5180" */
  url: string;
  /** Stop the editor */
  close: () => Promise<void>;
}

/** Starts the article editor */
export type StartEditor = (options: EditorOptions) => Promise<RunningEditor>;

/** How to use the `edaha` command */
export const USAGE = `Usage: edaha <command> [options]

Commands:
  build    Build the site into the config file's outputDir (and copy it into publishDir, if set)
  check    Check the site's and theme's templates for problems, by file and line, without building
  editor   Run the local article editor (only reachable from this computer)
  publish  Build and publish to configured publisher targets

Options:
  -c, --config <file>  The config file (default: the first edahaconfig file found in --dir, then in the nearest
                       package.json's folder). The site folder is the config file's folder.
  --dir <folder>       The folder to look for a config file in (default: the current folder)
  --site-url <url>     build, check: the website's absolute URL for feeds (default: SITE_URL, then the config's siteUrl)
  --output-dir <folder>
                       build: build into this folder instead, without copying into publishDir, e.g. to look at the
                       website before publishing
  --render             check: also render every page as the build would, without writing anything
  --port <number>      editor: the port to listen on (default: ${EDITOR_PORT})
  -t, --type <name>    publish: article type to publish (repeatable)
  -a, --article <name> publish: article slug or type/slug to publish (repeatable)
  -o, --output <name>  publish: output or output.target to publish (repeatable)
  -h, --help           Show this help
  -v, --version        Show edaha.md's version
`;

/** What the command line needs from its surroundings, so it can be tested */
export interface CliContext {
  /** The folder the command runs in */
  cwd: string;
  /** Environment variables */
  env: Record<string, string | undefined>;
  /** Where messages go */
  log: (message: string) => void;
  /** Where errors and warnings go */
  error: (message: string) => void;
  /** Builds the site (default: buildSite) */
  build?: (options: BuildOptions) => Promise<BuildResult>;
  /** Checks the site's templates (default: checkSite) */
  check?: (options: CheckOptions) => Promise<TemplateProblem[]>;
  /** Starts the editor (default: the editor package's startEditor, see loadEditor) */
  editor?: StartEditor;
}

/**
 * Load `startEditor` from the editor package. Throws with how to install it if it isn't installed.
 *
 * @param importPackage - imports a package by name (replaceable for tests)
 * @example
 * const startEditor = await loadEditor();
 * await startEditor({ siteDir: "my-site", port: EDITOR_PORT });
 */
export const loadEditor = async (
  importPackage: (name: string) => Promise<unknown> = (name) => import(name),
): Promise<StartEditor> => {
  try {
    return (
      (await importPackage(EDITOR_PACKAGE)) as { startEditor: StartEditor }
    ).startEditor;
  } catch (error) {
    // Only when the editor package itself is missing, not one of its own dependencies
    if (
      (error as NodeJS.ErrnoException).code === "ERR_MODULE_NOT_FOUND" &&
      (error as Error).message.includes(`'${EDITOR_PACKAGE}'`)
    )
      throw new Error(
        `The article editor isn't installed. Install it next to edaha.md with \`npm add -D ${EDITOR_PACKAGE}\` (or pnpm/yarn).`,
        { cause: error },
      );
    throw error;
  }
};

/**
 * edaha.md's version, from its package.json.
 *
 * @example
 * version(); // "0.2.0"
 */
export const version = (): string =>
  (
    JSON.parse(
      readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
    ) as { version: string }
  ).version;

/**
 * Read a port number from the command line.
 *
 * @example
 * parsePort("5180"); // 5180
 */
export const parsePort = (value: string): number => {
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65535)
    throw new Error(`--port must be a number from 1 to 65535, got "${value}"`);
  return port;
};

/** Load a site's .env without replacing environment variables already set */
export const loadSiteEnv = (
  siteDir: string,
  env: Record<string, string | undefined> = process.env,
): void => {
  const { error } = loadDotenv({
    path: resolve(siteDir, ".env"),
    processEnv: env,
    quiet: true,
  });
  if (error && (error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
};

/**
 * Run the `edaha` command with its arguments (without `node` and the script). Returns the exit code; for `editor`, it
 * returns once the editor is running.
 *
 * @example
 * await runCli(["build", "--dir", "my-site"], { cwd: process.cwd(), env: process.env, log: console.log, error: console.error });
 */
export const runCli = async (
  args: string[],
  context: CliContext,
): Promise<number> => {
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse(args);
  } catch (error) {
    context.error(`${(error as Error).message}\n\n${USAGE}`);
    return 1;
  }
  const { values, positionals } = parsed;
  if (values.version) {
    context.log(version());
    return 0;
  }
  const [command, ...rest] = positionals;
  if (values.help || !command) {
    context.log(USAGE);
    return values.help ? 0 : 1;
  }
  if (rest.length) {
    context.error(`Unexpected arguments: ${rest.join(" ")}\n\n${USAGE}`);
    return 1;
  }
  const siteDir = resolve(context.cwd, values.dir ?? ".");
  const configFile =
    values.config === undefined
      ? undefined
      : resolve(context.cwd, values.config);

  try {
    if (["build", "check", "editor", "publish"].includes(command)) {
      const envDir = configFile ? dirname(configFile) : siteDir;
      loadSiteEnv(envDir, context.env);
    }
    if (command === "build") {
      const result = await (context.build ?? buildSite)({
        siteDir,
        configFile,
        siteUrl: values["site-url"] ?? context.env.SITE_URL,
        logger: { warn: context.error },
        outputDir:
          values["output-dir"] === undefined
            ? undefined
            : resolve(context.cwd, values["output-dir"]),
      });
      context.log(
        `Built ${result.articles.length} articles (${result.files.length} files) into ${result.outputDir}` +
          (result.publishDir
            ? ` and copied them into ${result.publishDir}`
            : ""),
      );
      return 0;
    }
    if (command === "check") {
      const logger = { warn: context.error };
      const found = await (context.check ?? checkSite)({
        siteDir,
        configFile,
        logger,
      });
      // Pages are rendered once the templates read without problems, which would stop or repeat in every page
      const rendered =
        values.render && !found.length
          ? await (context.build ?? buildSite)({
              siteDir,
              configFile,
              siteUrl: values["site-url"] ?? context.env.SITE_URL,
              logger,
              dryRun: true,
            })
          : undefined;
      const problems = rendered?.problems ?? found;
      for (const problem of problems)
        context.error(formatProblem(problem, context.cwd));
      if (problems.length) {
        context.error(
          `Found ${problems.length} ${problems.length === 1 ? "problem" : "problems"} in the templates` +
            (values.render && !rendered
              ? "; pages are rendered once they are fixed"
              : ""),
        );
        return 1;
      }
      context.log(
        rendered
          ? `No problems found in the templates, or rendering ${rendered.files.length} pages`
          : "No problems found in the templates",
      );
      return 0;
    }
    if (command === "publish") {
      const result = await (context.build ?? buildSite)({
        siteDir,
        configFile,
        siteUrl: values["site-url"] ?? context.env.SITE_URL,
        logger: { warn: context.error },
      });
      const siteConfig = await loadSiteConfig({
        siteDir,
        configFile,
        logger: { warn: context.error },
      });
      const publish = siteConfig.config.publish;
      if (!Object.keys(publish).length)
        throw new Error("No publish targets are configured");

      const typeFilters = values.type ?? [];
      const articleFilters = values.article ?? [];
      const articles = result.articles.filter((article) => {
        const typeMatch =
          typeFilters.length === 0 || typeFilters.includes(article.type);
        const articleMatch =
          articleFilters.length === 0 ||
          articleFilters.some(
            (filter) =>
              filter === article.slug ||
              filter === `${article.type}/${article.slug}`,
          );
        return typeMatch && articleMatch;
      });
      const lists = (result.lists ?? []).filter(
        (list) => typeFilters.length === 0 || typeFilters.includes(list.type),
      );
      const items: PublishRunItem[] = await buildPublishItems(
        result,
        articles,
        lists,
      );

      const outputFilters = values.output ?? [];
      const selected: {
        output: string;
        target: string;
        config: PublishOutputTargetConfig;
      }[] = [];
      for (const [output, targets] of Object.entries(publish)) {
        for (const [target, targetConfig] of Object.entries(targets)) {
          if (
            outputFilters.length === 0 ||
            outputFilters.includes(output) ||
            outputFilters.includes(`${output}.${target}`)
          )
            for (const config of targetConfig)
              selected.push({ output, target, config });
        }
      }
      for (const filter of outputFilters) {
        const [output, target] = filter.split(".", 2);
        const exists =
          output !== undefined &&
          publish[output] !== undefined &&
          (target === undefined || publish[output]?.[target] !== undefined);
        if (!exists) throw new Error(`Unknown publish output "${filter}"`);
      }
      if (!selected.length)
        throw new Error("No publish targets matched --output");

      for (const selection of selected) {
        const pluginName = String(selection.config.plugin);
        const plugin = siteConfig.config.publishers.find((candidate) =>
          publisherPluginMatches(candidate, pluginName),
        );
        if (!plugin)
          throw new Error(
            `Publisher plugin "${pluginName}" isn't loaded by "plugins"`,
          );
        const config = resolvePublisherConfig(
          plugin,
          selection.config,
          context.env,
        );
        const contextData: PublishRunContext = {
          kind: "build",
          startTime: new Date(),
          endTime: undefined,
          status: "running",
          errors: [],
          config: {
            ...config,
            plugin: pluginName,
          },
          site: result.site,
        };
        await runPublisher(plugin, items, contextData);
        if (contextData.status === "errored") {
          const message =
            contextData.errors.at(-1)?.error.message ?? "Publishing failed";
          throw new Error(
            `${selection.output}${selection.target ? `.${selection.target}` : ""} (${pluginName}): ${message}`,
          );
        }
        context.log(
          `Published ${items.length} items to ${selection.output}${selection.target ? `.${selection.target}` : ""} with ${plugin.name}`,
        );
      }
      return 0;
    }
    if (command === "editor") {
      const editor = await (context.editor ?? (await loadEditor()))({
        siteDir,
        configFile,
        port: values.port === undefined ? EDITOR_PORT : parsePort(values.port),
      });
      context.log(
        `Article editor running at ${editor.url} (press Ctrl+C to stop)`,
      );
      return 0;
    }
  } catch (error) {
    context.error((error as Error).message);
    return 1;
  }
  context.error(`Unknown command "${command}"\n\n${USAGE}`);
  return 1;
};

/** Parse the command line's options */
const parse = (args: string[]) =>
  parseArgs({
    args,
    allowPositionals: true,
    options: {
      config: { type: "string", short: "c" },
      dir: { type: "string" },
      "site-url": { type: "string" },
      "output-dir": { type: "string" },
      port: { type: "string" },
      type: { type: "string", short: "t", multiple: true },
      article: { type: "string", short: "a", multiple: true },
      output: { type: "string", short: "o", multiple: true },
      render: { type: "boolean" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });
