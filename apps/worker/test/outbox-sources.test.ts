import { describe, expect, it } from "vitest";
import { outboxSources } from "../src/outbox-sources";

describe("投递器读哪些库", () => {
  it("没配时只读 DATABASE_URL，编号前缀仍是 core", () => {
    expect(outboxSources({ DATABASE_URL: "postgres://a/x" })).toEqual([
      { source: "core", url: "postgres://a/x" },
    ]);
  });

  it("分库时逐个列出，连接串里的等号保留", () => {
    expect(
      outboxSources({ OUTBOX_DATABASES: "core=postgres://a/x, identity=postgres://b/y?a=1" }),
    ).toEqual([
      { source: "core", url: "postgres://a/x" },
      { source: "identity", url: "postgres://b/y?a=1" },
    ]);
  });

  it("写错或重名时启动失败", () => {
    expect(() => outboxSources({ OUTBOX_DATABASES: "postgres://a/x" })).toThrow();
    expect(() => outboxSources({ OUTBOX_DATABASES: "a=postgres://x,a=postgres://y" })).toThrow();
    expect(() => outboxSources({})).toThrow();
  });
});
