import { localOrigin, fixtureCookie, origin } from "./backend.mjs";

// 应用和官网都要完成开发版握手后才能交互。仅转交示例站这两条热更新路径。
async function development(page, errors) {
  const sockets = new Set();
  page.once("close", () => {
    for (const remote of sockets) remote.close();
    sockets.clear();
  });
  await page.routeWebSocket(
    /^wss:\/\/event\.jiaoji\.test\/(?:site-assets\/)?_next\/hmr(?:\?|$)/,
    (ws) => {
      const local = new URL(ws.url());
      const remote = new WebSocket(
        localOrigin.replace("http:", "ws:") + local.pathname + local.search,
      );
      sockets.add(remote);
      remote.binaryType = "arraybuffer";
      const pending = [];
      ws.onMessage((message) => {
        if (remote.readyState === WebSocket.OPEN) remote.send(message);
        else if (remote.readyState === WebSocket.CONNECTING) pending.push(message);
      });
      remote.onopen = () => {
        for (const data of pending) remote.send(data);
        pending.length = 0;
      };
      remote.onmessage = ({ data }) => ws.send(typeof data === "string" ? data : Buffer.from(data));
      remote.onerror = () => {
        if (!page.isClosed()) errors.push("本机热更新连接失败");
      };
      remote.onclose = () => {
        sockets.delete(remote);
        if (!page.isClosed()) void ws.close();
      };
      ws.onClose(() => remote.close());
    },
  );
}

async function localRequest(page, route, url) {
  const cookies = await page.context().cookies(origin);
  const signed = cookies.some(
    ({ name, value }) => name === fixtureCookie.name && value === fixtureCookie.value,
  );
  const cookie = signed ? fixtureCookie.name + "=" + fixtureCookie.value : "";
  const response = await route.fetch({
    url: localOrigin + url.pathname + url.search,
    headers: { cookie },
    maxRedirects: 0,
    timeout: 60000,
  });
  try {
    await route.fulfill({ response });
  } finally {
    await response.dispose();
  }
}

export async function localOnly(page, errors) {
  await development(page, errors);
  await page.context().route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || /^\/(dev|mock-media|preview-assets)(\/|$)/.test(url.pathname)) {
      errors.push("拒绝非本机产品资源");
      return route.abort();
    }
    if (origin === localOrigin) return route.continue();
    try {
      await localRequest(page, route, url);
    } catch {
      if (!page.isClosed()) errors.push("本机服务未响应 " + url.pathname);
      await route.abort();
    }
  });
}
