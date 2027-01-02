import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readBlocks } from "./catalog.mjs";
import { readWindow } from "./isolation.mjs";
import { inspectBlock } from "./validate.mjs";

const relay = readBlocks().find(
  (b) =>
    b.engine === "records" &&
    b.collection.cardinality === "one" &&
    Array.isArray(b.collection.fields),
);
const external = {
  protocol: 1,
  surface: "widget",
  permissions: ["event.title", "records.write", "records.read"],
};
const block = { ...relay, engine: "external", external, settings: [], ai: [], notifications: [] };
function check(values) {
  inspectBlock({ ...block, ...values }, block.kind);
}

test("外部说明不得读取联系方式、登录信息和其他板块，权限与操作一致", () => {
  check({});
  for (const key of [
    "contacts",
    "profile",
    "cookies",
    "session",
    "activity.other",
    "fetch",
    "notify.request",
    "theme.unlisted",
    "event.title",
  ]) {
    assert.throws(
      () => check({ external: { ...external, permissions: [...external.permissions, key] } }),
      /权限/,
    );
  }
  assert.throws(() => check({ external: { ...external, permissions: ["event.title"] } }), /写入/);
  assert.throws(() => check({ external: { ...external, url: "https://example.invalid" } }), /未知/);
  assert.throws(() => check({ engine: "native" }), /跨引擎/);
});

test("构建只读文本，代码和权限变化都会使同意失效，换行差异不影响版本", () => {
  const folder = mkdtempSync(join(tmpdir(), "window-review-"));
  const file = join(folder, "window.txt"),
    info = join(folder, "block.json"),
    extra = join(folder, "index.ts");
  try {
    writeFileSync(info, JSON.stringify(block));
    writeFileSync(file, "throw new Error('不可执行')\n");
    const { digest } = readWindow(folder, block);
    writeFileSync(file, "throw new Error('不可执行')\r\n");
    assert.equal(readWindow(folder, block).digest, digest);
    assert.notEqual(readWindow(folder, { ...block, version: 2 }).digest, digest);
    const permissions = [...external.permissions, "theme"];
    assert.notEqual(
      readWindow(folder, { ...block, external: { ...external, permissions } }).digest,
      digest,
    );
    writeFileSync(file, "void 0");
    assert.notEqual(readWindow(folder, block).digest, digest);
    writeFileSync(file, "x".repeat(65537));
    assert.throws(() => readWindow(folder, block), /64 KB/);
    writeFileSync(extra, "throw 0");
    assert.throws(() => readWindow(folder, block), /只能放/);
  } finally {
    for (const path of [file, info, extra]) rmSync(path, { force: true });
    rmdirSync(folder);
  }
});

test("可选起草限定来源、操作者、读者和费用且不得自动发出", () => {
  const rule = {
    operation: "summary",
    sources: ["organizer.notes"],
    actor: "organizer",
    audience: "organizer",
    maximumFen: 20,
    publish: "confirm",
  };
  const inspect = (patch, overrides = {}) =>
    check({
      collection: undefined,
      external: undefined,
      engine: "automation",
      columns: [],
      actions: {},
      pages: ["settings"],
      ...overrides,
      automation: { ...rule, ...patch },
    });
  inspect({});
  for (const change of [
    { pages: [] },
    { pages: ["settings", "member"] },
    { settings: [{ control: "time", key: "opens_at", label: "开始时间" }] },
    { actions: { publish: ["organizer"] } },
  ])
    assert.throws(() => inspect({}, change));
  for (const extra of [
    { actor: "member" },
    { sources: ["contact"] },
    { sources: ["event.description"] },
    { maximumFen: 9 },
    { maximumFen: 0 },
    { audience: "member" },
    { publish: "auto" },
  ])
    assert.throws(() => inspect(extra));
});
