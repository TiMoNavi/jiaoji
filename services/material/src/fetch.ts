import { lookup } from "node:dns/promises";
import type { LookupAddress } from "node:dns";
import * as http from "node:http";
import * as https from "node:https";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
import type { z } from "zod";
import type { FetchLinkFailure } from "@jiaoji/schema";

type Failure = z.infer<typeof FetchLinkFailure>;
export class LinkError extends Error {
  constructor(
    public readonly reason: Failure["reason"],
    message: string,
  ) {
    super(message);
  }
}

const MAX_LINK_BYTES = 5 * 1024 * 1024;
const TRACKERS = /^(utm_.+|from|spm|fbclid|gclid|dclid|igshid|mc_(cid|eid))$/i;

export function normalizeLink(value: string) {
  if (value.length > 2048) throw new LinkError("blocked", "链接地址过长");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new LinkError("blocked", "链接格式无效");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port) {
    throw new LinkError("blocked", "仅支持标准 HTTP/HTTPS 公开链接");
  }
  url.hostname = url.hostname.replace(/\.$/u, "");
  url.hash = "";
  for (const key of new Set(url.searchParams.keys())) {
    if (TRACKERS.test(key)) url.searchParams.delete(key);
  }
  return url;
}

function publicAddress(address: string) {
  if (ipaddr.IPv4.isValid(address)) return ipaddr.IPv4.parse(address).range() === "unicast";
  const ip = ipaddr.IPv6.parse(address);
  // Restrict to globally routed IPv6 unicast and exclude documentation / special allocations.
  return ip.range() === "unicast" && ip.match(ipaddr.IPv6.parse("2000::"), 3);
}

export async function resolvePublicHost(host: string, resolve = lookup): Promise<LookupAddress[]> {
  host = host.replace(/^\[|\]$/g, "");
  if (
    /(^|\.)(?:localhost|local|internal|test)$/i.test(host) ||
    (!isIP(host) && !host.includes("."))
  ) {
    throw new LinkError("blocked", "链接目标不是公开地址");
  }
  const addresses = isIP(host)
    ? [{ address: host, family: isIP(host) }]
    : await resolve(host, { all: true });
  if (addresses.length === 0 || addresses.some(({ address }) => !publicAddress(address))) {
    throw new LinkError("blocked", "链接目标不是公开地址");
  }
  return addresses;
}

export type LinkResponse = { bytes: Buffer; url: URL; mime: string };
type FetchOptions = {
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
  redirects?: boolean;
  maxBytes?: number;
};

async function openApprovedHost(url: URL, options: FetchOptions, signal: AbortSignal) {
  const addresses = await abortable(resolvePublicHost(url.hostname), signal);
  const [address] = addresses;
  if (!address) throw new LinkError("blocked", "链接目标不是公开地址");
  // The connection uses the approved DNS answer. The original host stays in the TLS and HTTP checks.
  return new Promise<http.IncomingMessage>((resolve, reject) => {
    const request = (url.protocol === "https:" ? https : http).request(
      url,
      {
        lookup: (_hostname, options, callback) => {
          if (options.all) callback(null, addresses);
          else callback(null, address.address, address.family);
        },
        agent: false,
        signal,
        method: options.body === undefined ? "GET" : "POST",
        headers: {
          "Accept-Encoding": "identity",
          "User-Agent": "Jiaoji-Materials/1",
          ...options.headers,
        },
      },
      resolve,
    );
    request.once("error", reject);
    request.end(options.body);
  });
}
function assertReadable(response: http.IncomingMessage, status: number, limit: number) {
  if (
    status < 200 ||
    status >= 300 ||
    (response.headers["content-encoding"] && response.headers["content-encoding"] !== "identity")
  ) {
    response.destroy();
    if (status === 404) throw new LinkError("not_found", "链接不存在或未公开");
    if (
      status === 429 ||
      (status === 403 &&
        (response.headers["x-ratelimit-remaining"] === "0" || response.headers["retry-after"]))
    ) {
      throw new LinkError("rate_limited", "来源站点限制了访问频率");
    }
    throw new LinkError("failed", "来源站点未返回可读内容");
  }
  if (Number(response.headers["content-length"]) > limit) {
    response.destroy();
    throw new LinkError("too_large", "链接响应超过大小限制");
  }
}
async function readResponse(response: http.IncomingMessage, url: URL, limit: number) {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of response as AsyncIterable<Buffer>) {
    length += chunk.length;
    if (length > limit) {
      response.destroy();
      throw new LinkError("too_large", "链接响应超过大小限制");
    }
    chunks.push(chunk);
  }
  return {
    bytes: Buffer.concat(chunks, length),
    url,
    mime: response.headers["content-type"]?.split(";")[0]?.toLowerCase() ?? "",
  };
}
export async function fetchPublic(
  value: string,
  options: FetchOptions = {},
): Promise<LinkResponse> {
  let url = normalizeLink(value);
  const signal = options.signal ?? AbortSignal.timeout(10_000);
  const limit = options.maxBytes ?? MAX_LINK_BYTES;

  for (let redirects = 0; redirects <= 3; redirects++) {
    try {
      const response = await openApprovedHost(url, options, signal);
      const status = response.statusCode ?? 502;
      if ([301, 302, 303, 307, 308].includes(status)) {
        response.destroy();
        if (
          options.redirects === false ||
          options.headers?.Authorization ||
          redirects === 3 ||
          !response.headers.location
        ) {
          throw new LinkError("blocked", "链接重定向无法跟随");
        }
        url = normalizeLink(new URL(response.headers.location, url).href);
        continue;
      }
      assertReadable(response, status, limit);
      return await readResponse(response, url, limit);
    } catch (error) {
      if (error instanceof LinkError) throw error;
      if (signal.aborted) throw new LinkError("timeout", "读取链接超时");
      throw new LinkError("failed", "暂时无法读取链接");
    }
  }
  throw new LinkError("blocked", "链接重定向无法跟随");
}

function abortable<T>(promise: Promise<T>, signal: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) reject(signal.reason);
    else {
      const abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      void promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
    }
  });
}
