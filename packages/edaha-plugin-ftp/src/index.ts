import { posix } from "node:path";
import { Readable } from "node:stream";
import { Client } from "basic-ftp";
import type { PublisherPlugin } from "@lvl99dotcom/edaha.md/publishing";

interface FtpClientState {
  client: Client;
  basePath: string;
}

const state = (context: { [key: string]: unknown }): FtpClientState =>
  context.ftp as FtpClientState;

export const ftp: PublisherPlugin = {
  name: "FTP",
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
  },
  publish: {
    beforeAll: async (_items, context) => {
      const config = context.config;
      const client = new Client();
      await client.access({
        host: String(config.serverUrl ?? ""),
        port: Number(config.port ?? 21),
        user: String(config.username ?? ""),
        password:
          config.password === undefined ? undefined : String(config.password),
        secure: false,
      });
      context.ftp = {
        client,
        basePath: String(config.path ?? "/"),
      } satisfies FtpClientState;
    },
    item: async (item, context) => {
      const { client, basePath } = state(context);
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
      if (context.ftp) state(context).client.close();
    },
  },
};

export default ftp;
