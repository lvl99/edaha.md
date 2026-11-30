import { describe, expect, it, vi } from "vitest";
import {
  checkPublisherPlugins,
  isPublisherPlugin,
  publisherPluginMatches,
  resolvePublisherConfig,
  resolvePublisherSecret,
  runPublisher,
  type PublisherPlugin,
  type PublishRunContext,
  type PublishRunItem,
} from "../index.ts";

/** Create a promise controlled by the test */
const deferred = () => {
  let resolve!: (value: undefined) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<undefined>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe("publishing", () => {
  it("uses publisher field environment values as fallbacks without changing the configured target", () => {
    const plugin: PublisherPlugin = {
      name: "Test",
      options: {
        token: {
          type: "string",
          $edahaField: { env: "TOKEN", sensitive: true },
        },
      },
      publish: {},
    };
    const config = { plugin: "test" };
    expect(resolvePublisherConfig(plugin, config, { TOKEN: "secret" })).toEqual(
      {
        plugin: "test",
        token: "secret",
      },
    );
    expect(config).toEqual({ plugin: "test" });
    expect(
      resolvePublisherConfig(
        plugin,
        { ...config, token: { env: "OTHER" } },
        {
          TOKEN: "secret",
          OTHER: "override",
        },
      ).token,
    ).toBe("override");
    expect(() =>
      resolvePublisherConfig(
        plugin,
        { ...config, token: "saved" },
        {
          TOKEN: "secret",
        },
      ),
    ).toThrow(
      'Sensitive publisher option "token" must use an environment variable reference',
    );
    expect(resolvePublisherConfig(plugin, config, {})).toEqual(config);
  });

  it("rejects sensitive literals, malformed references and literal defaults without exposing values", () => {
    const plugin: PublisherPlugin = {
      name: "Test",
      options: {
        password: { type: "string", $edahaField: { sensitive: true } },
      },
      publish: {},
    };
    for (const value of [
      "private-value",
      null,
      { env: "" },
      { env: "PASSWORD", extra: "private-value" },
    ]) {
      try {
        resolvePublisherConfig(plugin, { plugin: "test", password: value }, {});
        throw new Error("Expected rejection");
      } catch (error) {
        expect((error as Error).message).toContain(
          'Sensitive publisher option "password"',
        );
        expect((error as Error).message).not.toContain("private-value");
      }
    }
    for (const schema of [
      {
        type: "string",
        default: "private-value",
        $edahaField: { sensitive: true },
      },
      {
        type: "string",
        $edahaField: { sensitive: true, defaultValue: "private-value" },
      },
      { type: "number", $edahaField: { sensitive: true } },
    ]) {
      expect(() =>
        resolvePublisherConfig(
          { ...plugin, options: { password: schema } },
          { plugin: "test" },
          {},
        ),
      ).toThrow('Sensitive publisher option "password"');
    }
  });

  it("resolves and checks sensitive fields inside objects and lists", () => {
    const plugin: PublisherPlugin = {
      name: "Test",
      options: {
        accounts: {
          type: "array",
          items: {
            type: "object",
            properties: {
              token: { type: "string", $edahaField: { sensitive: true } },
              password: {
                type: "string",
                $edahaField: { sensitive: true, env: "PASSWORD" },
              },
              label: { type: "string", $edahaField: { text: true } },
            },
          },
        },
      },
      publish: {},
    };
    const config = {
      plugin: "test",
      accounts: [{ token: { env: "TOKEN" }, label: "saved" }],
    };
    expect(
      resolvePublisherConfig(plugin, config, {
        TOKEN: "secret",
        PASSWORD: "password",
      }).accounts,
    ).toEqual([{ token: "secret", password: "password", label: "saved" }]);
    expect(() =>
      resolvePublisherConfig(
        plugin,
        {
          ...config,
          accounts: [{ token: "literal" }],
        },
        {},
      ),
    ).toThrow('Sensitive publisher option "accounts[0].token"');
    expect(() => resolvePublisherConfig(plugin, config, {})).toThrow(
      'Environment variable "TOKEN" is not set',
    );
    expect(() =>
      resolvePublisherConfig(
        {
          ...plugin,
          options: {
            accounts: {
              ...plugin.options.accounts,
              default: [{ token: "private-value" }],
            },
          },
        },
        { plugin: "test" },
        {},
      ),
    ).toThrow('Sensitive publisher option "accounts[0].token"');
    expect(() =>
      resolvePublisherConfig(
        {
          ...plugin,
          options: {
            accounts: {
              type: "array",
              items: {
                type: "string",
                default: "private-value",
                $edahaField: { sensitive: true },
              },
            },
          },
        },
        { plugin: "test", accounts: [] },
        {},
      ),
    ).toThrow('Sensitive publisher option "accounts[]"');
  });
  it("checks publisher plugins and resolves environment secrets", () => {
    const plugin: PublisherPlugin = {
      name: "Test",
      options: {},
      publish: {},
    };
    expect(isPublisherPlugin(plugin)).toBe(true);
    expect(
      resolvePublisherSecret(
        { env: "EDAHA_TEST_PASSWORD" },
        { EDAHA_TEST_PASSWORD: "secret" },
      ),
    ).toBe("secret");
  });

  it("matches publishers by package name, not display name", () => {
    const plugin: PublisherPlugin = {
      name: "Test Publisher",
      packageName: "@example/test-publisher",
      options: {},
      publish: {},
    };

    expect(publisherPluginMatches(plugin, "Test Publisher")).toBe(false);
    expect(publisherPluginMatches(plugin, "@example/test-publisher")).toBe(
      true,
    );
    expect(publisherPluginMatches(plugin, "Other Publisher")).toBe(false);
  });

  it("rejects ambiguous publisher identifiers", () => {
    const plugin: PublisherPlugin = {
      name: "First",
      packageName: "@example/shared",
      options: {},
      publish: {},
    };
    expect(() =>
      checkPublisherPlugins([plugin, { ...plugin, name: "Second" }]),
    ).toThrow('more than one plugin identified by "@example/shared"');
  });

  it("runs a publisher's hooks and records item errors", async () => {
    const beforeAll = vi.fn(async () => {});
    const item = vi.fn(async () => {
      throw new Error("Upload failed");
    });
    const catchHook = vi.fn(async () => {});
    const finallyHook = vi.fn(async () => {});
    const plugin: PublisherPlugin = {
      name: "Test",
      options: {},
      publish: {
        beforeAll,
        item,
        catch: catchHook,
        finally: finallyHook,
      },
    };
    const publishItem: PublishRunItem = {
      kind: "asset",
      file: {
        name: "index.html",
        path: "index.html",
        size: 0,
        mimeType: "text/html",
        content: new Uint8Array(),
        contentDigest: "",
      },
    };
    const context: PublishRunContext = {
      kind: "build",
      startTime: new Date(),
      endTime: undefined,
      status: "running",
      errors: [],
      config: { plugin: "Test" },
    };
    await runPublisher(plugin, [publishItem], context);
    expect(beforeAll).toHaveBeenCalledOnce();
    expect(item).toHaveBeenCalledOnce();
    expect(catchHook).toHaveBeenCalledOnce();
    expect(finallyHook).toHaveBeenCalledOnce();
    expect(context.status).toBe("errored");
  });

  it("runs bounded workers and waits for active items before aborting and cleaning up", async () => {
    const gates = Array.from({ length: 5 }, () => deferred());
    const started: number[] = [];
    const item = vi.fn(
      async (
        _item: PublishRunItem,
        _context: PublishRunContext,
        worker = 0,
      ) => {
        started.push(worker);
        await gates[worker]?.promise;
      },
    );
    const finallyHook = vi.fn(async () => {});
    const plugin: PublisherPlugin = {
      name: "Parallel",
      options: {},
      publish: {
        concurrency: 5,
        item,
        catch: async () => {
          throw new Error("Stopped");
        },
        finally: finallyHook,
      },
    };
    const items: PublishRunItem[] = Array.from({ length: 6 }, (_, index) => ({
      kind: "asset",
      file: {
        name: `${index}`,
        path: `${index}`,
        size: 0,
        mimeType: "text/plain",
        content: new Uint8Array(),
        contentDigest: "",
      },
    }));
    const context: PublishRunContext = {
      kind: "build",
      startTime: new Date(),
      endTime: undefined,
      status: "running",
      errors: [],
      config: { plugin: "Parallel" },
    };
    const onItem = vi.fn();
    const run = runPublisher(plugin, items, context, onItem);
    await vi.waitFor(() => expect(started).toEqual([0, 1, 2, 3, 4]));
    gates[0]?.reject(new Error("Upload failed"));
    await vi.waitFor(() => expect(context.errors).toHaveLength(1));
    expect(finallyHook).not.toHaveBeenCalled();
    for (const gate of gates.slice(1)) gate.resolve(undefined);
    await run;
    expect(item).toHaveBeenCalledTimes(5);
    expect(onItem).toHaveBeenCalledTimes(5);
    expect(finallyHook).toHaveBeenCalledOnce();
    expect(context.status).toBe("errored");
    expect(context.errors.at(-1)?.error.message).toBe("Stopped");
  });

  it("keeps publishers sequential unless they opt in", async () => {
    const first = deferred();
    const plugin: PublisherPlugin = {
      name: "Sequential",
      options: {},
      publish: {
        item: vi.fn(async () => {
          await first.promise;
        }),
      },
    };
    const item: PublishRunItem = {
      kind: "asset",
      file: {
        name: "index.html",
        path: "index.html",
        size: 0,
        mimeType: "text/html",
        content: new Uint8Array(),
        contentDigest: "",
      },
    };
    const context: PublishRunContext = {
      kind: "build",
      startTime: new Date(),
      endTime: undefined,
      status: "running",
      errors: [],
      config: { plugin: "Sequential" },
    };
    const run = runPublisher(plugin, [item, item], context);
    await vi.waitFor(() =>
      expect(plugin.publish.item).toHaveBeenCalledTimes(1),
    );
    first.resolve(undefined);
    await run;
    expect(plugin.publish.item).toHaveBeenCalledTimes(2);
  });

  it("uses a context-dependent concurrency limit and passes the actual worker count", async () => {
    const beforeAll = vi.fn(async () => {});
    const plugin: PublisherPlugin = {
      name: "Configured",
      options: {},
      publish: {
        concurrency: (context) => Number(context.config.limit),
        beforeAll,
      },
    };
    const item: PublishRunItem = {
      kind: "asset",
      file: {
        name: "index.html",
        path: "index.html",
        size: 0,
        mimeType: "text/html",
        content: new Uint8Array(),
        contentDigest: "",
      },
    };
    const context: PublishRunContext = {
      kind: "build",
      startTime: new Date(),
      endTime: undefined,
      status: "running",
      errors: [],
      config: { plugin: "Configured", limit: 3 },
    };
    expect(isPublisherPlugin(plugin)).toBe(true);
    await runPublisher(plugin, [item, item], context);
    expect(beforeAll).toHaveBeenLastCalledWith([item, item], context, 2);
    expect(context.status).toBe("completed");
    context.kind = "delete";
    await runPublisher(plugin, [item, item], context);
    expect(beforeAll).toHaveBeenLastCalledWith([item, item], context, 1);
    context.config.limit = 0;
    await runPublisher(plugin, [item], context);
    expect(context.status).toBe("errored");
    expect(context.errors[0]?.error.message).toBe(
      "Publisher concurrency must be a positive integer",
    );
    expect(beforeAll).toHaveBeenCalledTimes(2);
  });

  it("reports skipped items distinctly from completed items", async () => {
    const plugin: PublisherPlugin = {
      name: "Test",
      options: {},
      publish: { item: async () => false },
    };
    const item: PublishRunItem = {
      kind: "asset",
      file: {
        name: "index.html",
        path: "index.html",
        size: 1,
        mimeType: "text/html",
        content: new Uint8Array([1]),
        contentDigest: "",
      },
    };
    const context: PublishRunContext = {
      kind: "build",
      startTime: new Date(),
      endTime: undefined,
      status: "running",
      errors: [],
      config: { plugin: "Test" },
    };
    const onItem = vi.fn();

    await runPublisher(plugin, [item], context, onItem);

    expect(onItem).toHaveBeenCalledWith(
      expect.objectContaining({ item, status: "skipped" }),
    );
    expect(context.status).toBe("completed");
  });
});
