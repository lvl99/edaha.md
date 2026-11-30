import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  runPublisher,
  resolvePublisherConfig,
  type PublishRunContext,
  type PublishRunItem,
} from "@lvl99dotcom/edaha.md/publishing";
import { ftp } from "../src/index.ts";

/** Create a promise controlled by the test */
const deferred = () => {
  let resolve!: (value: undefined) => void;
  const promise = new Promise<undefined>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

const mock = vi.hoisted(() => ({
  nextId: 0,
  access: vi.fn(),
  pwd: vi.fn(),
  ensureDir: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  close: vi.fn(),
}));

vi.mock("basic-ftp", () => ({
  Client: class {
    id = mock.nextId++;
    access = (...args: unknown[]) => mock.access(this.id, ...args);
    pwd = () => mock.pwd(this.id);
    ensureDir = (path: string) => mock.ensureDir(this.id, path);
    uploadFrom = (_stream: unknown, path: string) => mock.upload(this.id, path);
    remove = (path: string) => mock.remove(this.id, path);
    close = () => mock.close(this.id);
  },
}));

/** Create a publishing item at the given path */
const item = (path: string): PublishRunItem => ({
  kind: "asset",
  file: {
    name: path,
    path,
    size: 1,
    mimeType: "text/plain",
    content: new Uint8Array([1]),
    contentDigest: "",
  },
});

/** Create a publishing context */
const context = (): PublishRunContext => ({
  kind: "build",
  startTime: new Date(),
  endTime: undefined,
  status: "running",
  errors: [],
  config: { plugin: "ftp", path: "public" },
});

describe("FTP publisher", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mock.nextId = 0;
    mock.pwd.mockResolvedValue("/home/deploy");
  });

  it("has the configured publisher name and options", () => {
    expect(ftp.name).toBe("FTP");
    expect(ftp.packageName).toBe("@lvl99dotcom/edaha-plugin-ftp");
    expect(ftp.options.serverUrl).toBeDefined();
    expect(ftp.publish.item).toBeTypeOf("function");
  });

  it("uploads five files concurrently using separate connections and absolute paths", async () => {
    const gate = deferred();
    mock.upload.mockImplementation(() => gate.promise);
    const runContext = context();
    const run = runPublisher(
      ftp,
      Array.from({ length: 6 }, (_, index) => item(`dir/${index}.txt`)),
      runContext,
    );
    await vi.waitFor(() => expect(mock.upload).toHaveBeenCalledTimes(5));
    expect(new Set(mock.upload.mock.calls.map(([id]) => id)).size).toBe(5);
    expect(mock.upload.mock.calls[0]?.[1]).toBe(
      "/home/deploy/public/dir/0.txt",
    );
    expect(mock.close).not.toHaveBeenCalled();
    gate.resolve(undefined);
    await run;
    expect(mock.upload).toHaveBeenCalledTimes(6);
    expect(mock.access).toHaveBeenCalledTimes(5);
    expect(mock.close).toHaveBeenCalledTimes(5);
    expect(runContext.status).toBe("completed");
  });

  it.each([1, 3, 7])(
    "limits concurrent uploads and connections to %i",
    async (limit) => {
      const gate = deferred();
      mock.upload.mockImplementation(() => gate.promise);
      const runContext = context();
      runContext.config = resolvePublisherConfig(
        ftp,
        {
          ...runContext.config,
          concurrentUploads: limit,
        },
        {},
      );
      const run = runPublisher(
        ftp,
        Array.from({ length: limit + 1 }, (_, index) =>
          item(`dir/${index}.txt`),
        ),
        runContext,
      );
      await vi.waitFor(() => expect(mock.upload).toHaveBeenCalledTimes(limit));
      expect(mock.access).toHaveBeenCalledTimes(limit);
      expect(new Set(mock.upload.mock.calls.map(([id]) => id)).size).toBe(
        limit,
      );
      gate.resolve(undefined);
      await run;
      expect(mock.upload).toHaveBeenCalledTimes(limit + 1);
      expect(mock.close).toHaveBeenCalledTimes(limit);
      expect(runContext.status).toBe("completed");
    },
  );

  it.each([0, -1, 1.5, "3", null, NaN, Number.MAX_SAFE_INTEGER + 1])(
    "rejects invalid concurrentUploads %s before opening a connection",
    async (value) => {
      const runContext = context();
      runContext.config.concurrentUploads = value;
      await runPublisher(ftp, [item("one")], runContext);
      expect(runContext.status).toBe("errored");
      expect(runContext.errors[0]?.error.message).toBe(
        '"concurrentUploads" must be a positive integer',
      );
      expect(mock.access).not.toHaveBeenCalled();
    },
  );

  it("opens only as many connections as there are files", async () => {
    const runContext = context();
    runContext.config.concurrentUploads = 7;
    await runPublisher(ftp, [item("one"), item("two")], runContext);
    expect(mock.access).toHaveBeenCalledTimes(2);
    expect(runContext.status).toBe("completed");
  });

  it("closes every connection when a connection fails", async () => {
    mock.access.mockImplementation((id) => {
      if (id === 2) throw new Error("Connection failed");
    });
    const runContext = context();
    await runPublisher(
      ftp,
      Array.from({ length: 5 }, (_, index) => item(`${index}`)),
      runContext,
    );
    expect(mock.close.mock.calls.map(([id]) => id)).toEqual([0, 1, 2]);
    expect(mock.upload).not.toHaveBeenCalled();
    expect(runContext.status).toBe("errored");
  });

  it("uses one connection for deletions without creating directories", async () => {
    const runContext = { ...context(), kind: "delete" as const };
    await runPublisher(ftp, [item("a"), item("b")], runContext);
    expect(mock.access).toHaveBeenCalledTimes(1);
    expect(mock.remove).toHaveBeenCalledTimes(2);
    expect(mock.ensureDir).not.toHaveBeenCalled();
    expect(mock.close).toHaveBeenCalledOnce();
    expect(runContext.status).toBe("completed");
  });
});
