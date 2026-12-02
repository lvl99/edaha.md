import { posix } from "node:path";
import { createHash, timingSafeEqual } from "node:crypto";
import Client from "ssh2-sftp-client";
import type {
  PublisherPlugin,
  PublishRunContext,
} from "@lvl99dotcom/edaha.md/publishing";

interface SftpClientState {
  clients: Client[];
  basePath: string;
  directories: Map<string, Promise<void>>;
  directoryQueue: Promise<void>;
}

/** An SFTP publisher that verifies configured SHA256 host-key fingerprints */
export interface SftpPublisherPlugin extends PublisherPlugin {
  readonly hostKeyFingerprintSupported: true;
}

/** Validate and decode an OpenSSH SHA256 host-key fingerprint */
const hostKeyFingerprint = (value: unknown): Buffer | undefined => {
  if (value === undefined) return undefined;
  if (typeof value === "string" && /^SHA256:[A-Za-z0-9+/]{43}$/.test(value)) {
    const encoded = value.slice(7);
    const decoded = Buffer.from(encoded, "base64");
    if (
      decoded.length === 32 &&
      decoded.toString("base64url") ===
        encoded.replace(/\+/g, "-").replace(/\//g, "_")
    )
      return decoded;
  }
  throw new Error('"hostKeyFingerprint" must be an OpenSSH SHA256 fingerprint');
};

/** Read the configured maximum number of concurrent uploads */
const concurrentUploads = ({ config }: PublishRunContext): number => {
  const value = config.concurrentUploads;
  if (value === undefined) return 5;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
    throw new Error('"concurrentUploads" must be a positive integer');
  return value;
};

/** Read the SFTP connections for this publishing run */
const state = (context: { [key: string]: unknown }): SftpClientState =>
  context.sftp as SftpClientState;

export const sftp: SftpPublisherPlugin = {
  name: "SFTP",
  packageName: "@lvl99dotcom/edaha-plugin-sftp",
  hostKeyFingerprintSupported: true,
  description: "Publish generated site files to an SFTP server.",
  options: {
    serverUrl: {
      title: "Server address",
      type: "string",
      $edahaField: { url: true },
    },
    port: {
      title: "Port",
      type: "number",
      $edahaField: { number: { min: 1, max: 65535 }, defaultValue: 22 },
    },
    username: {
      title: "Username",
      type: "string",
      $edahaField: { text: true },
    },
    password: {
      title: "Password",
      type: "string",
      $edahaField: { password: true, sensitive: true },
    },
    privateKey: {
      title: "Private key path",
      type: "string",
      $edahaField: { text: true },
    },
    hostKeyFingerprint: {
      title: "SSH host-key fingerprint (SHA256)",
      type: "string",
      $edahaField: { text: true },
    },
    path: {
      title: "Output path",
      type: "string",
      $edahaField: { text: true },
    },
    concurrentUploads: {
      title: "Concurrent uploads",
      type: "integer",
      minimum: 1,
      $edahaField: { number: { min: 1, step: 1 }, defaultValue: 5 },
    },
  },
  publish: {
    concurrency: concurrentUploads,
    beforeAll: async (_items, context, workerCount = 1) => {
      const config = context.config;
      const fingerprint = hostKeyFingerprint(config.hostKeyFingerprint);
      const serverUrl = String(config.serverUrl ?? "");
      context.sftp = {
        clients: [],
        basePath: String(config.path ?? "/"),
        directories: new Map(),
        directoryQueue: Promise.resolve(),
      } satisfies SftpClientState;
      const current = state(context);
      const privateKey =
        config.privateKey === undefined
          ? undefined
          : await import("node:fs/promises").then(({ readFile }) =>
              readFile(String(config.privateKey)),
            );
      for (let index = 0; index < workerCount; index++) {
        const client = new Client();
        current.clients.push(client);
        await client.connect({
          host: serverUrl,
          port: Number(config.port ?? 22),
          username: String(config.username ?? ""),
          password:
            config.password === undefined ? undefined : String(config.password),
          privateKey,
          ...(fingerprint && {
            hostVerifier: (key: Buffer) =>
              timingSafeEqual(
                createHash("sha256").update(key).digest(),
                fingerprint,
              ),
          }),
        });
      }
    },
    item: async (item, context, workerIndex = 0) => {
      const current = state(context);
      const client = current.clients[workerIndex];
      if (!client) throw new Error("SFTP connection is not available");
      const { basePath } = current;
      const remotePath = posix.join(basePath, item.file.path);
      if (context.kind === "delete") {
        await client.delete(remotePath);
        return;
      }
      const directory = posix.dirname(remotePath);
      let directoryReady = current.directories.get(directory);
      if (!directoryReady) {
        // Recursive mkdir calls can race while creating shared parent directories.
        directoryReady = current.directoryQueue.then(async () => {
          await client.mkdir(directory, true);
        });
        current.directoryQueue = directoryReady;
        current.directories.set(directory, directoryReady);
      }
      await directoryReady;
      await client.put(Buffer.from(item.file.content), remotePath);
    },
    catch: async ({ error }) => {
      throw new Error(`SFTP publishing aborted: ${error.message}`);
    },
    finally: async (context) => {
      if (!context.sftp) return;
      const results = await Promise.allSettled(
        state(context).clients.map((client) => client.end()),
      );
      const errors = results.filter((result) => result.status === "rejected");
      if (errors.length)
        throw new AggregateError(
          errors.map((result) => result.reason),
          "Could not close SFTP connections",
        );
    },
  },
};

export default sftp;
