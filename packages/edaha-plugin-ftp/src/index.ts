import { posix } from "node:path";
import { Readable } from "node:stream";
import { Client } from "basic-ftp";
import type {
  PublisherPlugin,
  PublishRunContext,
} from "@lvl99dotcom/edaha.md/publishing";

interface FtpClientState {
  clients: Client[];
  basePath: string;
}

/** Read the configured maximum number of concurrent uploads */
const concurrentUploads = ({ config }: PublishRunContext): number => {
  const value = config.concurrentUploads;
  if (value === undefined) return 5;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
    throw new Error('"concurrentUploads" must be a positive integer');
  return value;
};

/** Read the FTP connections for this publishing run */
const state = (context: { [key: string]: unknown }): FtpClientState =>
  context.ftp as FtpClientState;

export const ftp: PublisherPlugin = {
  name: "FTP",
  packageName: "@lvl99dotcom/edaha-plugin-ftp",
  description:
    "Publish generated site files to an FTP server. FTP credentials and content are not encrypted.",
  options: {
    serverUrl: {
      title: "Server address",
      type: "string",
      $edahaField: { url: true },
    },
    port: {
      title: "Port",
      type: "number",
      $edahaField: { number: { min: 1, max: 65535 }, defaultValue: 21 },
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
      context.ftp = {
        clients: [],
        basePath: String(config.path ?? "/"),
      } satisfies FtpClientState;
      const current = state(context);
      for (let index = 0; index < workerCount; index++) {
        const client = new Client();
        current.clients.push(client);
        await client.access({
          host: String(config.serverUrl ?? ""),
          port: Number(config.port ?? 21),
          user: String(config.username ?? ""),
          password:
            config.password === undefined ? undefined : String(config.password),
          secure: false,
        });
        if (index === 0 && !posix.isAbsolute(current.basePath))
          current.basePath = posix.resolve(
            await client.pwd(),
            current.basePath,
          );
      }
    },
    item: async (item, context, workerIndex = 0) => {
      const { clients, basePath } = state(context);
      const client = clients[workerIndex];
      if (!client) throw new Error("FTP connection is not available");
      const remotePath = posix.join(basePath, item.file.path);
      if (context.kind === "delete") {
        await client.remove(remotePath);
        return;
      }
      await client.ensureDir(posix.dirname(remotePath));
      await client.uploadFrom(
        Readable.from(Buffer.from(item.file.content)),
        remotePath,
      );
    },
    catch: async ({ error }) => {
      throw new Error(`FTP publishing aborted: ${error.message}`);
    },
    finally: async (context) => {
      if (!context.ftp) return;
      const results = await Promise.allSettled(
        state(context).clients.map(async (client) => client.close()),
      );
      const errors = results.filter((result) => result.status === "rejected");
      if (errors.length)
        throw new AggregateError(
          errors.map((result) => result.reason),
          "Could not close FTP connections",
        );
    },
  },
};

export default ftp;
