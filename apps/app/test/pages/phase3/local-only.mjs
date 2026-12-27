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

async function localRequest(route, url) {
  // 复制链接和长图会主动匿名重读。只传递本次请求确实携带的虚构会话。
  const example = fixtureCookie.name + "=" + fixtureCookie.value;
  const sent = await route.request().headerValue("cookie");
  const cookie = sent?.split(/;\s*/).includes(example) ? example : "";
  return route.fetch({
    url: localOrigin + url.pathname + url.search,
    headers: { cookie },
    maxRedirects: 0,
    timeout: 60000,
  });
}

async function relay(page, route, url, errors) {
  let response;
  try {
    response = await localRequest(route, url);
    await route.fulfill({ response });
  } catch (failure) {
    if (!page.isClosed()) errors.push("本机服务未响应 " + url.pathname + " " + failure.name);
    // 调用 fulfill 后拦截已结束，页面关闭时再 abort 会掩盖原来的错误。
    if (!response && !page.isClosed()) await route.abort();
  } finally {
    try {
      await response?.dispose();
    } catch (failure) {
      if (!page.isClosed()) errors.push("本机响应释放失败 " + failure.name);
    }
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
    return relay(page, route, url, errors);
  });
}
