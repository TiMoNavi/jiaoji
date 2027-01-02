import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { blocksRoot, readBlocks, root } from "../extensions/catalog.mjs";
import { readWindow } from "../extensions/isolation.mjs";

const port = 4873;
const file = (name) =>
  readFileSync(new URL(name, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const script = file("./bridge.mjs");
const style = file("./window.css");

export function site(parent) {
  const match = /^http:\/\/(localhost|127\.0\.0\.1):([1-9]\d{0,4})$/.exec(parent);
  if (!match || new URL(parent).origin !== parent || Number(match[2]) === port)
    throw new Error("请指定主页面的本机来源和端口，例如 http://localhost:14772");
  const host = match[1] === "localhost" ? "127.0.0.1" : "localhost";
  return { parent, authority: host + ":" + port };
}

function headers(parent) {
  const hash = (value) => "'sha256-" + createHash("sha256").update(value).digest("base64") + "'";
  const policy = [
    "default-src 'none'",
    "connect-src 'none'",
    "script-src " + hash(script),
    "style-src " + hash(style),
    "worker-src blob:",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors " + parent,
    "sandbox allow-scripts",
  ];
  return {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": policy.join("; "),
    "Permissions-Policy":
      "camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=(), clipboard-read=(), clipboard-write=()",
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  };
}

function documentFor(parent, block, digest, source) {
  // 说明和脚本的联合指纹就是窗口地址。程序仅以数据形式交给浏览器里的 Worker。
  const program = Buffer.from(source, "utf8").toString("base64");
  const permissions = block.external.permissions.join(",");
  const fields = block.collection.fields.map((f) => f.id).join(",");
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>独立小窗口</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>${style}</style></head>
<body data-parent="${parent}" data-version="${block.version}" data-digest="${digest}" data-program="${program}"
  data-permissions="${permissions}" data-fields="${fields}">
<main><h2></h2><p role="status">正在打开…</p><button type="button" hidden></button></main>
<script type="module">${script}</script></body></html>`;
}

function documents(parent) {
  const pages = new Map();
  for (const block of readBlocks()) {
    if (block.engine !== "external") continue;
    const { source, digest } = readWindow(join(root, blocksRoot, block.kind), block);
    const path = `/window/${block.kind}/${block.version}/${digest}`;
    pages.set(path, documentFor(parent, block, digest, source));
  }
  return pages;
}

export function handler(origin) {
  const { parent, authority } = site(origin);
  const pages = documents(parent);
  const policy = headers(parent);
  return (req, res) => {
    const h = req.headers;
    if (
      req.method !== "GET" ||
      h.host !== authority ||
      h.cookie !== undefined ||
      h.authorization !== undefined ||
      h["sec-fetch-dest"] !== "iframe" ||
      h["sec-fetch-mode"] !== "navigate" ||
      !pages.has(req.url)
    )
      return res.writeHead(404, policy).end();
    res.writeHead(200, policy).end(pages.get(req.url));
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const origin = process.argv[2];
  const server = createServer({ requestTimeout: 5000, headersTimeout: 5000 }, handler(origin));
  server.listen(port, "127.0.0.1", () => {
    console.info("隔离窗口已就绪，仅接受 " + origin + " 的嵌入。");
  });
}
