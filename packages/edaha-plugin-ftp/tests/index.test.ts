import { describe, expect, it } from "vitest";
import { ftp } from "../src/index.ts";

describe("FTP publisher", () => {
  it("has the configured publisher name and options", () => {
    expect(ftp.name).toBe("FTP");
    expect(ftp.options.serverUrl).toBeDefined();
    expect(ftp.publish.item).toBeTypeOf("function");
  });
});
