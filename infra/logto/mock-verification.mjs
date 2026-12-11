import { createServer } from "node:http";

const nextSend = new Map();

createServer(async (request, response) => {
  if (request.method !== "POST" || !["/sms", "/email"].includes(request.url)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const size = 4096;
    const chunks = [];
    let length = 0;
    for await (const chunk of request) {
      length += chunk.length;
      if (length > size) {
        response.writeHead(413).end();
        return;
      }
      chunks.push(chunk);
    }
    const { to, type, payload } = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (typeof to !== "string" || !to || !/^\d{4,12}$/.test(payload?.code ?? "")) {
      response.writeHead(400).end();
      return;
    }
    const now = Date.now();
    for (const [key, allowedAt] of nextSend) {
      if (allowedAt <= now) nextSend.delete(key);
    }
    if (nextSend.has(to) || nextSend.size >= 500) {
      response.writeHead(429, { "Retry-After": "60" }).end();
      return;
    }
    nextSend.set(to, now + 60_000);
    console.info(JSON.stringify({ channel: request.url.slice(1), to, type, code: payload.code }));
    response.writeHead(204).end();
  } catch {
    response.writeHead(400).end();
  }
}).listen(8080, "0.0.0.0").requestTimeout = 5000;
