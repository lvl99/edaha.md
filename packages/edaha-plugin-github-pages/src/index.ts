import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, normalize, resolve, sep } from "node:path";
import { promisify } from "node:util";
import type {
  PublisherPlugin,
  PublishRunContext,
} from "@lvl99dotcom/edaha.md/publishing";

const execFileAsync = promisify(execFile);

interface GitHubPagesState {
  dir: string;
  branch: string;
  gitEnv: NodeJS.ProcessEnv;
  commitMessage: string;
  authorName: string;
  authorEmail: string;
}

/** Resolve an owner/repository pair or an HTTPS repository URL */
export const githubRepositoryUrl = (
  repository: string,
  host = "github.com",
): string => {
  const value = repository.trim();
  if (/^https?:\/\//.test(value)) return value;
  if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value))
    return `https://${host}/${value}.git`;
  throw new Error(
    `"repository" must be an owner/repository name or HTTPS Git URL, got "${repository}"`,
  );
};

/** Resolve a deployment path and reject absolute or escaping paths */
export const safeDeploymentPath = (dir: string, path: string): string => {
  const clean = normalize(path).replace(/\\/g, "/");
  if (
    clean.startsWith("/") ||
    clean === ".." ||
    clean.startsWith(`..${"/"}`) ||
    clean.includes("\0")
  )
    throw new Error(`Unsafe deployment file path "${path}"`);
  const target = resolve(dir, ...clean.split("/"));
  const fromDir = resolve(dir);
  if (target !== fromDir && !target.startsWith(`${fromDir}${sep}`))
    throw new Error(`Unsafe deployment file path "${path}"`);
  return target;
};

const state = (context: { [key: string]: unknown }): GitHubPagesState =>
  context.githubPages as GitHubPagesState;

/** Run Git with authentication supplied through process environment, not command arguments */
const git = async (
  dir: string,
  env: NodeJS.ProcessEnv,
  ...args: string[]
): Promise<string> => {
  const result = await execFileAsync("git", args, {
    cwd: dir,
    env,
    encoding: "utf8",
  });
  return result.stdout.trim();
};

/** Remove generated/deployment files while preserving Git metadata */
const clearDeploymentFiles = async (dir: string): Promise<void> => {
  for (const name of await readdir(dir))
    if (name !== ".git")
      await rm(join(dir, name), { recursive: true, force: true });
};

/** Create a GitHub Pages publisher plugin */
export const githubPages: PublisherPlugin = {
  name: "GitHub Pages",
  description: "Publish a generated site to a GitHub Pages branch.",
  options: {
    repository: {
      title: "Repository",
      description: "An owner/repository name or HTTPS Git URL.",
      type: "string",
      $edahaField: { text: true },
    },
    branch: {
      title: "Deployment branch",
      type: "string",
      $edahaField: { text: true, defaultValue: "gh-pages" },
    },
    token: {
      title: "GitHub token",
      description: "A fine-grained personal access token.",
      type: "string",
      $edahaField: {
        password: true,
        sensitive: true,
        env: "EDAHA_PLUGIN_GITHUB_PAGES_TOKEN",
      },
    },
    cname: {
      title: "Custom domain",
      description:
        "Optional domain written to the deployment branch's CNAME file.",
      type: "string",
      $edahaField: { text: true },
    },
    noJekyll: {
      title: "Disable Jekyll",
      type: "boolean",
      $edahaField: { checkbox: true, defaultValue: true },
    },
    commitMessage: {
      title: "Commit message",
      type: "string",
      $edahaField: {
        text: true,
        defaultValue: "Publish website with edaha.md",
      },
    },
    authorName: {
      title: "Commit author name",
      type: "string",
      $edahaField: { text: true, defaultValue: "edaha.md" },
    },
    authorEmail: {
      title: "Commit author email",
      type: "string",
      $edahaField: {
        text: true,
        defaultValue: "edaha-publisher@localhost",
      },
    },
  },
  publish: {
    beforeAll: async (_items, context) => {
      const config = context.config;
      const repository = String(config.repository ?? "").trim();
      const token = String(config.token ?? "").trim();
      const branch = String(config.branch ?? "gh-pages").trim();
      if (!repository) throw new Error('"repository" is required');
      if (!token) throw new Error('"token" is required');
      if (!/^[A-Za-z0-9._/-]+$/.test(branch))
        throw new Error(`Invalid GitHub Pages branch "${branch}"`);

      const host = String(config.host ?? "github.com").trim();
      const repoUrl = githubRepositoryUrl(repository, host);
      const dir = await mkdtemp(join(tmpdir(), "edaha-github-pages-"));
      const encodedToken = Buffer.from(`x-access-token:${token}`).toString(
        "base64",
      );
      const gitEnv = {
        ...process.env,
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: "http.extraHeader",
        GIT_CONFIG_VALUE_0: `Authorization: basic ${encodedToken}`,
      };

      let branchExists = false;
      try {
        await git(
          dir,
          gitEnv,
          "ls-remote",
          "--exit-code",
          "--heads",
          repoUrl,
          `refs/heads/${branch}`,
        );
        branchExists = true;
      } catch {
        branchExists = false;
      }

      await rm(dir, { recursive: true, force: true });
      await mkdir(dir, { recursive: true });

      if (branchExists) {
        await git(
          dir,
          gitEnv,
          "clone",
          "--single-branch",
          "--branch",
          branch,
          repoUrl,
          dir,
        );
      } else {
        await git(dir, gitEnv, "clone", repoUrl, dir);
        await git(dir, gitEnv, "checkout", "--orphan", branch);
        await clearDeploymentFiles(dir);
      }

      if (context.kind === "build") await clearDeploymentFiles(dir);

      if (config.noJekyll !== false)
        await writeFile(join(dir, ".nojekyll"), "");
      else await rm(join(dir, ".nojekyll"), { force: true });

      if (typeof config.cname === "string" && config.cname.trim())
        await writeFile(join(dir, "CNAME"), `${config.cname.trim()}\n`);
      else await rm(join(dir, "CNAME"), { force: true });

      context.githubPages = {
        dir,
        branch,
        gitEnv,
        commitMessage: String(
          config.commitMessage ?? "Publish website with edaha.md",
        ),
        authorName: String(config.authorName ?? "edaha.md"),
        authorEmail: String(config.authorEmail ?? "edaha-publisher@localhost"),
      } satisfies GitHubPagesState;
    },
    item: async (item, context) => {
      const deployment = state(context);
      const target = safeDeploymentPath(deployment.dir, item.file.path);
      if (context.kind === "delete") {
        await rm(target, { force: true });
        return;
      }
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, item.file.content);
    },
    catch: async ({ error }) => {
      throw new Error(`GitHub Pages publishing aborted: ${error.message}`);
    },
    finally: async (context) => {
      if (!context.githubPages) return;
      const deployment = state(context);
      try {
        await git(deployment.dir, deployment.gitEnv, "add", "-A");
        const changed = await git(
          deployment.dir,
          deployment.gitEnv,
          "status",
          "--porcelain",
        );
        if (!changed) return;
        await git(
          deployment.dir,
          deployment.gitEnv,
          "-c",
          `user.name=${deployment.authorName}`,
          "-c",
          `user.email=${deployment.authorEmail}`,
          "commit",
          "--message",
          deployment.commitMessage,
        );
        await git(
          deployment.dir,
          deployment.gitEnv,
          "push",
          "origin",
          `HEAD:refs/heads/${deployment.branch}`,
        );
      } finally {
        await rm(deployment.dir, { recursive: true, force: true });
      }
    },
  },
};

export default githubPages;
