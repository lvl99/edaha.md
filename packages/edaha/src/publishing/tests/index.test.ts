import { describe, expect, it, vi } from "vitest";
import {
  isPublisherPlugin,
  resolvePublisherSecret,
  runPublisher,
  type PublisherPlugin,
  type PublishRunContext,
  type PublishRunItem,
} from "../index.ts";

describe("publishing", () => {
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
});
