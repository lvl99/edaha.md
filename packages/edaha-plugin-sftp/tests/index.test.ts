import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  runPublisher,
  resolvePublisherConfig,
  type PublishRunContext,
  type PublishRunItem,
} from "@lvl99dotcom/edaha.md/publishing";
import { sftp } from "../src/index.ts";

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
  connect: vi.fn(),
  mkdir: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(),
  end: vi.fn(),
}));

vi.mock("ssh2-sftp-client", () => ({
  default: class {
    id = mock.nextId++;
    connect = (...args: unknown[]) => mock.connect(this.id, ...args);
    mkdir = (path: string, recursive: boolean) =>
      mock.mkdir(this.id, path, recursive);
    put = (_content: unknown, path: string) => mock.put(this.id, path);
    delete = (path: string) => mock.delete(this.id, path);
    end = () => mock.end(this.id);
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
  config: { plugin: "sftp", path: "/public" },
});

describe("SFTP publisher", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mock.nextId = 0;
  });

  it("has the configured publisher name and options", () => {
    expect(sftp.name).toBe("SFTP");
    expect(sftp.packageName).toBe("@lvl99dotcom/edaha-plugin-sftp");
    expect(sftp.options.serverUrl).toBeDefined();
    expect(sftp.publish.item).toBeTypeOf("function");
  });

  it("verifies the configured SHA256 fingerprint on every connection", async () => {
    const runContext = context();
    runContext.config.hostKeyFingerprint =
      "SHA256:CfEOS9w3pHE4KlqjcQFwWyWMmyRvvPoehydyMhTxpzg";
    await runPublisher(sftp, [item("one"), item("two")], runContext);
    expect(sftp.hostKeyFingerprintSupported).toBe(true);
    expect(mock.connect).toHaveBeenCalledTimes(2);
    for (const [, options] of mock.connect.mock.calls) {
      expect(options.hostVerifier(Buffer.from("host-key"))).toBe(true);
      expect(options.hostVerifier(Buffer.from("another-key"))).toBe(false);
    }
    expect(runContext.status).toBe("completed");
  });

  it("aborts publishing when the server key does not match", async () => {
    mock.connect.mockImplementation((_id, options) => {
      if (!options.hostVerifier(Buffer.from("untrusted-key")))
        throw new Error("Host key verification failed");
    });
    const runContext = context();
    runContext.config.hostKeyFingerprint =
      "SHA256:CfEOS9w3pHE4KlqjcQFwWyWMmyRvvPoehydyMhTxpzg";
    await runPublisher(sftp, [item("one")], runContext);
    expect(runContext.status).toBe("errored");
    expect(runContext.errors[0]?.error.message).toBe(
      "Host key verification failed",
    );
    expect(mock.put).not.toHaveBeenCalled();
    expect(mock.end).toHaveBeenCalledOnce();
  });

  it.each([
    "",
    null,
    42,
    "SHA256:bad",
    "SHA256:CfEOS9w3pHE4KlqjcQFwWyWMmyRvvPoehydyMhTxpzh",
    "SHA256:CfEOS9w3pHE4KlqjcQFwWyWMmyRvvPoehydyMhTxpzg=",
  ])(
    "rejects malformed host fingerprints before connecting: %s",
    async (value) => {
      const runContext = context();
      runContext.config.hostKeyFingerprint = value;
      await runPublisher(sftp, [item("one")], runContext);
      expect(runContext.status).toBe("errored");
      expect(runContext.errors[0]?.error.message).toContain(
        '"hostKeyFingerprint"',
      );
      expect(mock.connect).not.toHaveBeenCalled();
    },
  );

  it("preserves unpinned connections when no fingerprint is configured", async () => {
    await runPublisher(sftp, [item("one")], context());
    expect(mock.connect.mock.calls[0]?.[1].hostVerifier).toBeUndefined();
  });

  it("uploads five files concurrently on separate connections after creating their shared directory", async () => {
    const gate = deferred();
    mock.put.mockImplementation(() => gate.promise);
    const runContext = context();
    const run = runPublisher(
      sftp,
      Array.from({ length: 6 }, (_, index) => item(`dir/${index}.txt`)),
      runContext,
    );
    await vi.waitFor(() => expect(mock.put).toHaveBeenCalledTimes(5));
    expect(new Set(mock.put.mock.calls.map(([id]) => id)).size).toBe(5);
    expect(mock.mkdir).toHaveBeenCalledTimes(1);
    expect(mock.mkdir).toHaveBeenCalledWith(0, "/public/dir", true);
    expect(mock.end).not.toHaveBeenCalled();
    gate.resolve(undefined);
    await run;
    expect(mock.put).toHaveBeenCalledTimes(6);
    expect(mock.end).toHaveBeenCalledTimes(5);
    expect(runContext.status).toBe("completed");
  });

  it.each([1, 3, 7])(
    "limits concurrent uploads and connections to %i",
    async (limit) => {
      const gate = deferred();
      mock.put.mockImplementation(() => gate.promise);
      const runContext = context();
      runContext.config = resolvePublisherConfig(
        sftp,
        {
          ...runContext.config,
          concurrentUploads: limit,
        },
        {},
      );
      const run = runPublisher(
        sftp,
        Array.from({ length: limit + 1 }, (_, index) =>
          item(`dir/${index}.txt`),
        ),
        runContext,
      );
      await vi.waitFor(() => expect(mock.put).toHaveBeenCalledTimes(limit));
      expect(mock.connect).toHaveBeenCalledTimes(limit);
      expect(new Set(mock.put.mock.calls.map(([id]) => id)).size).toBe(limit);
      gate.resolve(undefined);
      await run;
      expect(mock.put).toHaveBeenCalledTimes(limit + 1);
      expect(mock.end).toHaveBeenCalledTimes(limit);
      expect(runContext.status).toBe("completed");
    },
  );

  it.each([0, -1, 1.5, "3", null, NaN, Number.MAX_SAFE_INTEGER + 1])(
    "rejects invalid concurrentUploads %s before opening a connection",
    async (value) => {
      const runContext = context();
      runContext.config.concurrentUploads = value;
      await runPublisher(sftp, [item("one")], runContext);
      expect(runContext.status).toBe("errored");
      expect(runContext.errors[0]?.error.message).toBe(
        '"concurrentUploads" must be a positive integer',
      );
      expect(mock.connect).not.toHaveBeenCalled();
    },
  );

  it("opens only as many connections as there are files", async () => {
    const runContext = context();
    runContext.config.concurrentUploads = 7;
    await runPublisher(sftp, [item("one"), item("two")], runContext);
    expect(mock.connect).toHaveBeenCalledTimes(2);
    expect(runContext.status).toBe("completed");
  });

  it("serializes creation of different directories that may share ancestors", async () => {
    const first = deferred();
    mock.mkdir.mockImplementationOnce(() => first.promise);
    const run = runPublisher(
      sftp,
      [item("new/a/one"), item("new/b/two")],
      context(),
    );
    await vi.waitFor(() => expect(mock.mkdir).toHaveBeenCalledTimes(1));
    expect(mock.put).not.toHaveBeenCalled();
    first.resolve(undefined);
    await run;
    expect(mock.mkdir).toHaveBeenCalledTimes(2);
    expect(mock.put).toHaveBeenCalledTimes(2);
  });

  it("closes every connection when a connection fails", async () => {
    mock.connect.mockImplementation((id) => {
      if (id === 2) throw new Error("Connection failed");
    });
    const runContext = context();
    await runPublisher(
      sftp,
      Array.from({ length: 5 }, (_, index) => item(`${index}`)),
      runContext,
    );
    expect(mock.end.mock.calls.map(([id]) => id)).toEqual([0, 1, 2]);
    expect(mock.put).not.toHaveBeenCalled();
    expect(runContext.status).toBe("errored");
  });

  it("uses one connection for deletions without creating directories", async () => {
    const runContext = { ...context(), kind: "delete" as const };
    await runPublisher(sftp, [item("a"), item("b")], runContext);
    expect(mock.connect).toHaveBeenCalledTimes(1);
    expect(mock.delete).toHaveBeenCalledTimes(2);
    expect(mock.mkdir).not.toHaveBeenCalled();
    expect(mock.end).toHaveBeenCalledOnce();
    expect(runContext.status).toBe("completed");
  });
});
