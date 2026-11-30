import { sep } from "node:path";
import { describe, expect, it } from "vitest";
import {
  githubPages,
  githubRepositoryUrl,
  safeDeploymentPath,
} from "../src/index.ts";

describe("GitHub Pages publisher", () => {
  it("defines its publisher options", () => {
    expect(githubPages.name).toBe("GitHub Pages");
    expect(githubPages.packageName).toBe(
      "@lvl99dotcom/edaha-plugin-github-pages",
    );
    expect(githubPages.options.repository).toBeDefined();
    expect(githubPages.options.token).toBeDefined();
    expect(githubPages.options.cname).toBeDefined();
  });

  it("builds HTTPS URLs from owner/repository names", () => {
    expect(githubRepositoryUrl("lvl99/edaha.md")).toBe(
      "https://github.com/lvl99/edaha.md.git",
    );
  });

  it("preserves explicit HTTPS repository URLs", () => {
    const url = "https://github.com/lvl99/edaha.md.git";
    expect(githubRepositoryUrl(url)).toBe(url);
  });

  it("rejects invalid repository names", () => {
    expect(() => githubRepositoryUrl("edaha.md")).toThrow(
      '"repository" must be an owner/repository name',
    );
  });

  it("rejects deployment paths that escape the branch folder", () => {
    expect(() => safeDeploymentPath("/tmp/site", "../secret.txt")).toThrow(
      "Unsafe deployment file path",
    );
    expect(() => safeDeploymentPath("/tmp/site", "/etc/passwd")).toThrow(
      "Unsafe deployment file path",
    );
  });

  it("allows paths beneath the deployment folder", () => {
    expect(
      safeDeploymentPath("/tmp/site", `news${sep}hello${sep}index.html`),
    ).toBe("/tmp/site/news/hello/index.html");
  });
});
