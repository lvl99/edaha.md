import { createServer as createHttpServer } from "node:http";
import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createServer as createViteServer } from "vite";
import config from "../vite.config.ts";
import { ArticleStore } from "../src/server/store/index.ts";

const FIXTURE = fileURLToPath(
  new URL("../../edaha/src/shared/tests/fixtures/site", import.meta.url),
);

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("development editor environment", () => {
  it.each([
    { existing: undefined, expected: "test-token" },
    { existing: "shell-token", expected: "shell-token" },
  ])(
    "loads the site .env for publisher credentials (existing: $existing)",
    async ({ existing, expected }) => {
      const dir = await mkdtemp(join(tmpdir(), "edaha-vite-env-"));
      await cp(FIXTURE, dir, { recursive: true });
      const configPath = join(dir, "edahaconfig.yml");
      const siteConfig = await readFile(configPath, "utf8");
      await writeFile(
        configPath,
        siteConfig.replace("publishDir: ../site\n", ""),
      );
      await writeFile(
        join(dir, ".env"),
        "EDAHA_PLUGIN_GITHUB_PAGES_TOKEN=test-token\n",
      );
      vi.stubEnv("EDAHA_SITE_DIR", dir);
      vi.stubEnv("EDAHA_PLUGIN_GITHUB_PAGES_TOKEN", existing);

      const beforeAll = vi.fn(async () => {});
      vi.spyOn(ArticleStore.prototype, "publishing").mockResolvedValue({
        publish: {
          production: {
            testing: [{ plugin: "@example/publisher" }],
          },
        },
        publishers: [
          {
            name: "Test publisher",
            packageName: "@example/publisher",
            options: {
              token: {
                type: "string",
                $edahaField: {
                  env: "EDAHA_PLUGIN_GITHUB_PAGES_TOKEN",
                  sensitive: true,
                },
              },
            },
            publish: { beforeAll },
          },
        ],
      });

      const vite = await createViteServer({
        ...config,
        configFile: false,
        logLevel: "silent",
        server: { ...config.server, middlewareMode: true },
      });
      const http = createHttpServer(vite.middlewares);
      try {
        await new Promise<void>((resolve) =>
          http.listen(0, "127.0.0.1", resolve),
        );
        const address = http.address();
        if (!address || typeof address === "string")
          throw new Error("Editor test server did not start");
        const response = await fetch(
          `http://127.0.0.1:${address.port}/api/publish`,
          {
            method: "POST",
            headers: {
              Origin: "http://127.0.0.1:5180",
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ kind: "save" }),
          },
        );
        const events = (await response.text())
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        expect(events.at(-1)).toMatchObject({
          type: "complete",
          result: { status: "completed" },
        });
        expect(beforeAll).toHaveBeenCalledWith(
          expect.any(Array),
          expect.objectContaining({
            config: expect.objectContaining({ token: expected }),
          }),
          expect.any(Number),
        );
        expect(JSON.stringify(events)).not.toContain(expected);
      } finally {
        await new Promise<void>((resolve, reject) =>
          http.close((error) => (error ? reject(error) : resolve())),
        );
        await vite.close();
      }
    },
  );
});
