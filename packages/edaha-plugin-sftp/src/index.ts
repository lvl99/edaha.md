import { posix } from "node:path";
import Client from "ssh2-sftp-client";
import type { PublisherPlugin } from "@lvl99dotcom/edaha.md/publishing";

interface SftpClientState {
  client: Client;
  basePath: string;
}

const state = (context: { [key: string]: unknown }): SftpClientState =>
  context.sftp as SftpClientState;

export const sftp: PublisherPlugin = {
  name: "SFTP",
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
    path: {
      title: "Output path",
      type: "string",
      $edahaField: { text: true },
    },
  },
  publish: {
    beforeAll: async (_items, context) => {
      const config = context.config;
      const serverUrl = String(config.serverUrl ?? "");
      const client = new Client();
      await client.connect({
        host: serverUrl,
        port: Number(config.port ?? 22),
        username: String(config.username ?? ""),
        password:
          config.password === undefined ? undefined : String(config.password),
        privateKey:
          config.privateKey === undefined
            ? undefined
            : await import("node:fs/promises").then(({ readFile }) =>
                readFile(String(config.privateKey)),
              ),
      });
      context.sftp = {
        client,
        basePath: String(config.path ?? "/"),
      } satisfies SftpClientState;
    },
    item: async (item, context) => {
      const { client, basePath } = state(context);
      const remotePath = posix.join(basePath, item.file.path);
      if (context.kind === "delete") {
        await client.delete(remotePath);
        return;
      }
      await client.mkdir(posix.dirname(remotePath), true);
      await client.put(Buffer.from(item.file.content), remotePath);
    },
    catch: async ({ error }) => {
      throw new Error(`SFTP publishing aborted: ${error.message}`);
    },
    finally: async (context) => {
      if (context.sftp) await state(context).client.end();
    },
  },
};

export default sftp;
