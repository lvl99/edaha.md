import type { MetadataDefinitions } from "../generator/metadata/index.ts";
import type {
  TemplateDataArticle,
  TemplateDataArticleType,
  TemplateDataList,
  TemplateDataSite,
  TemplateDataAlternate,
} from "../generator/types/index.ts";

/** A publisher plugin's option schemas */
export type PublisherOptionSchema = MetadataDefinitions;

/** A file included in a publishing run */
export interface PublishFile {
  name: string;
  path: string;
  size: number;
  mimeType: string;
  content: Uint8Array;
  contentDigest: string;
}

/** An alternate file published with an article or list */
export interface PublishRunItemAlternate extends TemplateDataAlternate {
  file: PublishFile;
}

/** An article file in a publishing run */
export interface PublishRunItemArticle {
  kind: "article";
  file: PublishFile;
  article?: Omit<TemplateDataArticle, "alternates"> & {
    alternates: PublishRunItemAlternate[];
  };
  type?: TemplateDataArticleType;
}

/** A list or feed file in a publishing run */
export interface PublishRunItemList {
  kind: "list";
  file: PublishFile;
  list?: Omit<TemplateDataList, "alternates" | "feeds"> & {
    alternates: PublishRunItemAlternate[];
    feeds: PublishRunItemAlternate[];
  };
  type?: TemplateDataArticleType;
}

/** An asset file in a publishing run */
export interface PublishRunItemAsset {
  kind: "asset";
  file: PublishFile;
  articles?: (TemplateDataArticle & {
    context: TemplateDataArticle["meta"];
  })[];
}

/** One generated file handled by a publisher */
export type PublishRunItem =
  PublishRunItemArticle | PublishRunItemList | PublishRunItemAsset;

/** One error caught during a publishing run */
export interface PublishRunItemError {
  timestamp: Date;
  error: Error;
  item?: PublishRunItem;
}

/** State shared with every hook in a publishing run */
export interface PublishRunContext {
  kind: "build" | "save" | "delete";
  startTime: Date;
  endTime: undefined | Date;
  status: "running" | "errored" | "completed";
  errors: PublishRunItemError[];
  config: PublishOutputTargetConfig;
  site?: TemplateDataSite;
  [key: string]: unknown;
}

/** One configured publisher target */
export interface PublishOutputTargetConfig {
  plugin: string;
  name?: string;
  [key: string]: unknown;
}

/** Configured publisher services, grouped by output and target key (empty for a direct output) */
export type PublishConfig = Record<
  string,
  Record<string, PublishOutputTargetConfig[]>
>;

/** Publisher plugin interface */
export interface PublisherPlugin {
  name: string;
  /** Package name used to select the publisher in a target */
  packageName?: string;
  description?: string;
  options: PublisherOptionSchema;
  publish: {
    /** Item completion depends on the final publishing step */
    deferItemCompletion?: boolean;
    /** Maximum simultaneous item hooks for builds and saves; defaults to one */
    concurrency?: number | ((context: PublishRunContext) => number);
    beforeAll?: (
      items: readonly PublishRunItem[],
      context: PublishRunContext,
      /** Number of workers that will handle this run */
      workerCount?: number,
    ) => Promise<void>;
    item?: (
      item: PublishRunItem,
      context: PublishRunContext,
      /** Stable zero-based worker index for managing per-worker resources */
      workerIndex?: number,
    ) => Promise<void> | Promise<boolean>;
    catch?: (
      error: PublishRunItemError,
      context: PublishRunContext,
    ) => Promise<void>;
    finally?: (context: PublishRunContext) => Promise<void>;
  };
}

/** Publisher plugins supplied by an embedding application, keyed by package name */
export type PublisherFallbacks = Readonly<Record<string, PublisherPlugin>>;
