import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import * as editorApi from "../../index";
import {
  CLIENT_DIR,
  EDITOR_BASE,
  EDITOR_PORT,
  createEditorServer,
  editorPage,
  editorPort,
  editorUrl,
  startEditor,
} from "..";

const FIXTURE = fileURLToPath(
  new URL("../../../../edaha/src/shared/tests/fixtures/site", import.meta.url),
);

/** A copy of the fixture site and a folder of built editor files */
const setup = async () => {
  const root = await mkdtemp(join(tmpdir(), "edaha-editor-"));
  const siteDir = join(root, "site");
  const clientDir = join(root, "client");
  await cp(FIXTURE, siteDir, { recursive: true });
  await mkdir(join(clientDir, "assets"), { recursive: true });
  await writeFile(
    join(clientDir, "index.html"),
    "<edaha-editor></edaha-editor>",
  );
  await writeFile(join(clientDir, "assets/main.js"), "console.log(1)");
  await writeFile(join(clientDir, "assets/data.unknownext"), "data");
  await writeFile(join(clientDir, ".hidden"), "secret");
  return { root, siteDir, clientDir };
};

describe("editorUrl and CLIENT_DIR", () => {
  it("should give the editor's local address, and the built page's folder", () => {
    expect(editorUrl(5180)).toBe("http://127.0.0.1:5180");
    expect(CLIENT_DIR).toMatch(/[/\\]dist[/\\]client$/);
  });
});

describe("editorPage", () => {
  it("should set the options as attributes of the editor element", () => {
    const html = "<body><edaha-editor></edaha-editor></body>";
    expect(editorPage(html, {})).toBe(html);
    expect(editorPage(html, { hideTitle: true })).toBe(
      "<body><edaha-editor hide-title></edaha-editor></body>",
    );
    expect(editorPage(html, { hideThemeSwitcher: true })).toBe(
      "<body><edaha-editor hide-theme-switcher></edaha-editor></body>",
    );
  });
});

describe("createEditorServer", () => {
  it("reports fallback support only when its core supports config and build fallbacks", async () => {
    expect(editorApi.EDITOR_PUBLISHER_FALLBACKS_SUPPORTED).toBe(true);
    expect(editorApi.EDITOR_PUBLISHER_POLICY_SUPPORTED).toBe(true);
    vi.resetModules();
    vi.doMock(
      "@lvl99dotcom/edaha.md/generator/build",
      async (importOriginal) => ({
        ...(await importOriginal<
          typeof import("@lvl99dotcom/edaha.md/generator/build")
        >()),
        PUBLISHER_FALLBACKS_SUPPORTED: undefined,
      }),
    );
    try {
      expect(
        (await import("../../index")).EDITOR_PUBLISHER_FALLBACKS_SUPPORTED,
      ).toBe(false);
    } finally {
      vi.doUnmock("@lvl99dotcom/edaha.md/generator/build");
      vi.resetModules();
    }
  });

  it("reports unsupported fallbacks when its core cannot reload config with them", async () => {
    vi.resetModules();
    vi.doMock(
      "@lvl99dotcom/edaha.md/generator/configFile",
      async (importOriginal) => ({
        ...(await importOriginal<
          typeof import("@lvl99dotcom/edaha.md/generator/configFile")
        >()),
        PUBLISHER_FALLBACKS_SUPPORTED: undefined,
      }),
    );
    try {
      expect(
        (await import("../../index")).EDITOR_PUBLISHER_FALLBACKS_SUPPORTED,
      ).toBe(false);
    } finally {
      vi.doUnmock("@lvl99dotcom/edaha.md/generator/configFile");
      vi.resetModules();
    }
  });

  it("applies a publisher policy to the reloaded config and selected plugin before publishing", async () => {
    const { siteDir, clientDir } = await setup();
    const configPath = join(siteDir, "edahaconfig.yml");
    const base = (await readFile(configPath, "utf8")).replace(
      "publishDir: ../site\n",
      "",
    );
    const writeConfig = async (pin: boolean) =>
      writeFile(
        configPath,
        base +
          "\nplugins:\n  - example-publisher\npublish:\n  production:\n    testing:\n      - plugin: example-publisher\n" +
          (pin ? "        hostKeyFingerprint: trusted-pin\n" : ""),
      );
    await writeConfig(true);
    const item = vi.fn(async () => {});
    const fallback = {
      name: "Fallback",
      hostKeyFingerprintSupported: true,
      options: {},
      publish: { item },
    };
    const app = await createEditorServer({
      siteDir,
      clientDir,
      publisherFallbacks: {
        "example-publisher": fallback,
      },
      validatePublisher: ({ plugin, config }) => {
        if (
          !("hostKeyFingerprintSupported" in plugin) ||
          plugin.hostKeyFingerprintSupported !== true ||
          !config.hostKeyFingerprint
        )
          throw new Error("Verified host key required");
      },
    });
    const publish = async () => {
      const response = await app.request("/api/publish", {
        method: "POST",
        headers: {
          Origin: editorUrl(EDITOR_PORT),
          "Content-Type": "application/json",
        },
        body: "{}",
      });
      return (await response.text())
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
        .at(-1).result;
    };
    expect((await publish()).status).toBe("completed");
    expect(item).toHaveBeenCalled();
    item.mockClear();
    await writeConfig(false);
    expect(await publish()).toMatchObject({
      status: "errored",
      errors: ["Verified host key required"],
    });
    expect(item).not.toHaveBeenCalled();
    await writeConfig(true);
    const pkg = join(siteDir, "node_modules/example-publisher");
    await mkdir(pkg, { recursive: true });
    await writeFile(join(pkg, "package.json"), '{"main":"index.js"}');
    await writeFile(
      join(pkg, "index.js"),
      'module.exports = { name: "Old", options: {}, publish: {} };',
    );
    expect(await publish()).toMatchObject({
      status: "errored",
      errors: ["Verified host key required"],
    });
    expect(item).not.toHaveBeenCalled();
  });
  it("uses fallback publishers for config reload and the editor's publish build", async () => {
    const { siteDir, clientDir } = await setup();
    const configPath = join(siteDir, "edahaconfig.yml");
    const item = vi.fn(async () => {});
    await writeFile(
      configPath,
      (await readFile(configPath, "utf8")).replace(
        "publishDir: ../site\n",
        "",
      ) +
        "\nplugins:\n  - example-publisher\npublish:\n  production:\n    testing:\n      - plugin: example-publisher\n",
    );
    const app = await createEditorServer({
      siteDir,
      clientDir,
      publisherFallbacks: {
        "example-publisher": {
          name: "Fallback",
          options: {},
          publish: { item },
        },
      },
    });
    const choices = await app.request("/api/publish/choices");
    expect(await choices.text()).toContain("example-publisher");
    const response = await app.request("/api/publish", {
      method: "POST",
      headers: {
        Origin: editorUrl(EDITOR_PORT),
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    const events = (await response.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(events.at(-1).result.status).toBe("completed");
    expect(item).toHaveBeenCalled();
  });
  it("reports unsupported exclusions when its installed core lacks the capability", async () => {
    vi.resetModules();
    vi.doMock(
      "@lvl99dotcom/edaha.md/generator/build",
      async (importOriginal) => ({
        ...(await importOriginal<
          typeof import("@lvl99dotcom/edaha.md/generator/build")
        >()),
        BUILD_FILE_EXCLUSION_SUPPORTED: undefined,
      }),
    );
    try {
      const api = await import("../../index");
      expect(api.EDITOR_PUBLISH_FILE_EXCLUSION_SUPPORTED).toBe(false);
    } finally {
      vi.doUnmock("@lvl99dotcom/edaha.md/generator/build");
      vi.resetModules();
    }
  });

  it("passes file exclusions to editor-triggered builds", async () => {
    expect(editorApi.EDITOR_PUBLISH_FILE_EXCLUSION_SUPPORTED).toBe(true);
    const { siteDir, clientDir } = await setup();
    const configPath = join(siteDir, "edahaconfig.yml");
    await writeFile(
      configPath,
      (await readFile(configPath, "utf8")).replace("publishDir: ../site\n", ""),
    );
    await mkdir(join(siteDir, "static"), { recursive: true });
    await writeFile(join(siteDir, "static/skip.txt"), "skip");
    await writeFile(join(siteDir, "static/keep.txt"), "keep");
    const app = await createEditorServer({
      siteDir,
      clientDir,
      excludeFile: (path) => path.endsWith("skip.txt"),
    });
    const response = await app.request("/api/publish", {
      method: "POST",
      headers: {
        Origin: editorUrl(EDITOR_PORT),
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    await response.text();
    expect(await readFile(join(siteDir, "build/keep.txt"), "utf8")).toBe(
      "keep",
    );
    await expect(readFile(join(siteDir, "build/skip.txt"))).rejects.toThrow();
  });
  it("should serve the editor page and its files", async () => {
    const { siteDir, clientDir } = await setup();
    const app = await createEditorServer({ siteDir, clientDir });
    const page = await app.request("/");
    expect(page.status).toBe(200);
    expect(page.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(await page.text()).toBe("<edaha-editor></edaha-editor>");
    const script = await app.request(`${EDITOR_BASE}assets/main.js`);
    expect(script.headers.get("Content-Type")).toBe("text/javascript");
    expect(await script.text()).toBe("console.log(1)");
    expect(
      (await app.request(`${EDITOR_BASE}assets/data.unknownext`)).headers.get(
        "Content-Type",
      ),
    ).toBe("application/octet-stream");
    for (const path of ["missing.js", ".hidden", "assets//main.js", "assets"])
      expect((await app.request(`${EDITOR_BASE}${path}`)).status, path).toBe(
        404,
      );
  });

  it("should hide the title and theme switcher when asked", async () => {
    const { siteDir, clientDir } = await setup();
    const app = await createEditorServer({
      siteDir,
      clientDir,
      hideTitle: true,
      hideThemeSwitcher: true,
    });
    expect(await (await app.request("/")).text()).toBe(
      "<edaha-editor hide-title hide-theme-switcher></edaha-editor>",
    );
  });

  it("should serve the built editor page from CLIENT_DIR by default", async () => {
    const { siteDir } = await setup();
    const page = await (await createEditorServer({ siteDir })).request("/");
    // dist/client exists once the package is built
    expect(page.status).toBe(
      existsSync(join(CLIENT_DIR, "index.html")) ? 200 : 500,
    );
  });

  it("should explain when the editor page hasn't been built", async () => {
    const { root, siteDir } = await setup();
    const app = await createEditorServer({
      siteDir,
      clientDir: join(root, "none"),
    });
    const page = await app.request("/");
    expect(page.status).toBe(500);
    expect(await page.text()).toContain(
      "The editor page is missing; build it with `pnpm build`",
    );
  });

  it("should serve the API, the site's static files and the theme's, allowing changes only from its own address", async () => {
    const { siteDir, clientDir } = await setup();
    const app = await createEditorServer({
      siteDir,
      clientDir,
      port: 5555,
      fetch: (async () => new Response("")) as unknown as typeof fetch,
    });
    expect(await (await app.request("/api/types")).json()).toEqual({
      article: { labelSingle: "Article", labelPlural: "Articles" },
    });
    expect((await app.request("/base.css")).status).toBe(200);
    const remove = (origin: string) =>
      app.request("/api/articles/article/first", {
        method: "DELETE",
        headers: { Origin: origin },
      });
    expect((await remove(editorUrl(EDITOR_PORT))).status).toBe(403);
    expect((await remove(editorUrl(5555))).status).toBe(204);
  });

  it("should only show previews, embed frames and their files at the previews' own address", async () => {
    const { siteDir, clientDir } = await setup();
    const app = await createEditorServer({ siteDir, clientDir, port: 5555 });
    const preview = "http://localhost:5555";
    expect((await app.request(`${preview}/`)).status).toBe(404);
    expect((await app.request(`${preview}/_editor/main.js`)).status).toBe(404);
    expect((await app.request(`${preview}/api/types`)).status).toBe(404);
    expect((await app.request(`${preview}/base.css`)).status).toBe(200);
    // The editor's own address shows the editor
    expect((await app.request("http://127.0.0.1:5555/")).status).toBe(200);
  });

  it("should let other pages given show previews in frames, besides the editor's", async () => {
    const { siteDir, clientDir } = await setup();
    const ancestors = async (frameAncestors?: string[]) => {
      const app = await createEditorServer({
        siteDir,
        clientDir,
        port: 5555,
        frameAncestors,
      });
      const css = await app.request("http://localhost:5555/base.css");
      return /frame-ancestors ([^;]*)/.exec(
        css.headers.get("content-security-policy") ?? "",
      )?.[1];
    };
    expect(await ancestors()).toBe("'self' http://127.0.0.1:5555");
    expect(await ancestors(["http://localhost:5173", "file:"])).toBe(
      "'self' http://127.0.0.1:5555 http://localhost:5173 file:",
    );
  });

  it("should allow changes from the default port's address when no port is given", async () => {
    const { siteDir, clientDir } = await setup();
    const app = await createEditorServer({ siteDir, clientDir });
    const response = await app.request("/api/articles/article/first", {
      method: "DELETE",
      headers: { Origin: editorUrl(EDITOR_PORT) },
    });
    expect(response.status).toBe(204);
    expect(editorPort({})).toBe(EDITOR_PORT);
  });
});

describe("startEditor", () => {
  it("should listen on this computer only until closed", async () => {
    const { siteDir, clientDir } = await setup();
    const editor = await startEditor({ siteDir, clientDir, port: 51802 });
    expect(editor.url).toBe("http://127.0.0.1:51802");
    expect(await (await fetch(`${editor.url}/api/types`)).json()).toEqual({
      article: { labelSingle: "Article", labelPlural: "Articles" },
    });
    await editor.close();
    await expect(fetch(`${editor.url}/api/types`)).rejects.toThrow();
    // Closing again fails, as it isn't running
    await expect(editor.close()).rejects.toThrow("not running");
  });

  it("should answer requests without the network, checking where changes come from", async () => {
    const { siteDir, clientDir } = await setup();
    const editor = await startEditor({ siteDir, clientDir, port: 51803 });
    try {
      const types = await editor.fetch(new Request(`${editor.url}/api/types`));
      expect(await types.json()).toEqual({
        article: { labelSingle: "Article", labelPlural: "Articles" },
      });
      const change = (origin?: string) =>
        editor.fetch(
          new Request(`${editor.url}/api/convert/html`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(origin ? { Origin: origin } : {}),
            },
            body: JSON.stringify({ markdown: "Hi" }),
          }),
        );
      expect((await change()).status).toBe(403);
      expect((await change(editor.url)).status).toBe(200);
    } finally {
      await editor.close();
    }
  });

  it("should fail when the port is taken", async () => {
    const { siteDir, clientDir } = await setup();
    const first = await startEditor({ siteDir, clientDir, port: 51801 });
    try {
      await expect(
        startEditor({ siteDir, clientDir, port: 51801 }),
      ).rejects.toThrow("EADDRINUSE");
    } finally {
      await first.close();
    }
  });
});
