import { describe, expect, it } from "vitest";
import { sftp } from "../src/index.ts";

describe("SFTP publisher", () => {
  it("has the configured publisher name and options", () => {
    expect(sftp.name).toBe("SFTP");
    expect(sftp.options.serverUrl).toBeDefined();
    expect(sftp.publish.item).toBeTypeOf("function");
  });
});
