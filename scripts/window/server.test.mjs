import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { blocksRoot, root, readBlocks } from "../extensions/catalog.mjs";
import { readWindow } from "../extensions/isolation.mjs";
import { handler, site } from "./server.mjs";
import { parseCard, validBoot, validInput } from "./bridge.mjs";

const origin = "http://localhost:14772";
const respond = handler(origin);
const external = readBlocks().filter((item) => item.engine === "external");
const headers = {
  host: "127.0.0.1:4873",
  "sec-fetch-dest": "iframe",
  "sec-fetch-mode": "navigate",
};
function serve(url, overrides, method = "GET") {
  const req = { method, url, headers: { ...headers, ...overrides } };
  const result = {};
  respond(req, {
    writeHead(status, fields) {
      return {
        end(body) {
          Object.assign(result, { status, fields, body });
        },
      };
    },
  });
  return result;
}

test("只接受一个明确的主站，每次都换到另一本机主机名", () => {
  assert.equal(site(origin).authority, "127.0.0.1:4873");
  assert.equal(site("http://127.0.0.1:3000").authority, "localhost:4873");
  for (const source of [
    "http://localhost",
    origin + "/",
    origin + "?a",
    "http://localhost:4873",
    "https://example.invalid:8080",
  ])
    assert.throws(() => site(source));
});

function rejectsUnexpectedRequests(address) {
  assert.equal(serve(address + "?extra").status, 404);
  assert.equal(serve(address, {}, "POST").status, 404);
  for (const change of [
    { cookie: "" },
    { authorization: "" },
    { host: "localhost:4873" },
    { "sec-fetch-dest": "document" },
    { "sec-fetch-mode": "cors" },
  ])
    assert.equal(serve(address, change).status, 404);
}

test("对每个声明用同一地址规则返回静态页面，程序只作为数据，脚本与样式都有固定摘要", () => {
  assert.ok(external.length);
  for (const block of external) {
    const { source, digest } = readWindow(join(root, blocksRoot, block.kind), block);
    const address = "/window/" + block.kind + "/" + block.version + "/" + digest;
    const { status, fields, body } = serve(address);
    assert.equal(status, 200);
    const policy = fields["Content-Security-Policy"];
    for (const rule of [
      "default-src 'none'",
      "connect-src 'none'",
      "worker-src blob:",
      "sandbox allow-scripts",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors " + origin,
    ])
      assert.ok(policy.split("; ").includes(rule));
    assert.doesNotMatch(policy, /allow-same-origin|unsafe-|https:|data:/);
    for (const kind of ["style", "script"]) {
      const parts = [
        ...body.matchAll(new RegExp("<" + kind + "[^>]*>([\\s\\S]*?)</" + kind + ">", "g")),
      ];
      assert.equal(parts.length, 1);
      const hash = createHash("sha256").update(parts[0][1]).digest("base64");
      assert.ok(policy.includes(kind + "-src 'sha256-" + hash + "'"));
    }
    assert.equal(
      Buffer.from(/data-program="([^"]+)"/.exec(body)[1], "base64").toString("utf8"),
      source,
    );
    assert.equal(fields["Cache-Control"], "no-store");
    assert.equal(fields["Referrer-Policy"], "no-referrer");
    rejectsUnexpectedRequests(address);
  }
});

const nonce = "0".repeat(32);
const fixture = {
  parent: origin,
  version: "1",
  digest: "a".repeat(64),
  permissions: "event.title,records.read",
  fields: "note",
};
test("握手必须来自指定父窗口并匹配来源、端口、版本、摘要与信道", () => {
  const source = {};
  const data = { protocol: 1, type: "boot", version: 1, digest: fixture.digest, nonce };
  const message = { data, origin, ports: [{}], source };
  assert.ok(validBoot(message, source, fixture));
  for (const change of [
    { source: {} },
    { origin: "null" },
    { origin: "http://localhost:3000" },
    { ports: [] },
    ...[{ version: 2 }, { digest: "" }, { nonce: "" }, { extra: true }, { protocol: 2 }].map(
      (e) => ({ data: { ...data, ...e } }),
    ),
  ])
    assert.equal(validBoot({ ...message, ...change }, source, fixture), false);
});

test("只接受声明内的公开字段和限长的本板块记录", () => {
  assert.ok(validInput({ event: { title: "测试" }, records: [{ note: "你好" }] }, fixture));
  assert.ok(
    validInput({ self: { nickname: "小禾" } }, { ...fixture, permissions: "self.nickname" }),
  );
  for (const value of [
    { self: { nickname: "小禾" } },
    { event: { phase: "此时" } },
    { event: { id: 1 } },
    { records: [{ id: "1" }] },
    { records: [{ note: "超".repeat(501) }] },
    { records: Array(21).fill({}) },
    { login: {} },
    { contacts: [] },
    { other: { records: [] } },
    { url: "https://example.invalid" },
    { theme: {} },
  ])
    assert.equal(validInput(value, fixture), false);
});

test("窗口输出仅含限长纯文本，不能夹带动作、身份和地址", () => {
  const card = { title: "一句话", text: "你好", button: "再读一句" };
  assert.deepEqual(parseCard(JSON.stringify(card)), card);
  for (const bad of [
    { title: "" },
    { button: 123 },
    { text: "超".repeat(501) },
    { action: "submit" },
    { url: "https://example.invalid" },
    { user_id: "1" },
    { html: "" },
    { text: {} },
  ])
    assert.equal(parseCard(JSON.stringify({ ...card, ...bad })), undefined);
  assert.equal(parseCard(card), undefined);
  assert.equal(parseCard("{"), undefined);
});
