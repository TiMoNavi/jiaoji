/** 被动核对同意前的请求和回包。只保留类别、状态码与计数，不记录地址、表单和正文。 */
import { check, site } from "../../invitation-live-api.mjs";

function kind(path) {
  if (path.startsWith("/api/auth/")) return "入口";
  if (path.startsWith("/api/avatars/")) return "头像";
  if (path.includes("/contacts/images/")) return "联系图";
  if (path.endsWith("/contacts")) return path.startsWith("/api/me/") ? "本人联系设置" : "联系栏";
  if (path.startsWith("/api/profiles/")) return "主页";
  if (path.startsWith("/api/contacts/")) return "好友关系";
  if (path.startsWith("/api/match/people/")) return "活动画像";
  if (path.startsWith("/api/match/")) return "活动找人";
  if (path.startsWith("/api/conversations/")) return "独立起草";
  if (path.startsWith("/api/me") || path.startsWith("/api/account/")) return "本人资料";
  return "其他接口";
}

function sensitive(text, peer) {
  if (text.includes(peer.contact) || text.includes(encodeURIComponent(peer.contact))) return "文字";
  if (text.includes("/contacts/images/")) return "图片地址";
  if (text.includes("ticket=") || /"ticket"\s*:/u.test(text)) return "临时图片字段";
  if (peer.codes.some(({ bytes }) => text.includes(bytes.toString("base64")))) return "图片内容";
}

function inspectInput(request, peer, summary, record) {
  try {
    const body = request.postDataBuffer();
    if (!body?.length) return;
    const binary = peer.codes.some(({ bytes }) => body.includes(bytes));
    const raw = body.toString("utf8");
    const text = request.headers()["content-type"]?.includes("json")
      ? JSON.stringify(JSON.parse(raw))
      : raw;
    const found = binary ? "图片内容" : (sensitive(raw, peer) ?? sensitive(text, peer));
    if (found) summary.report("请求命中", record, "表单" + found);
  } catch (error) {
    summary.report("无法核对", record, "表单" + failure(error));
  }
}

function failure(error) {
  const message = String(error?.message);
  if (
    /No resource with given identifier|No data found for resource|No resource with given id/i.test(
      message,
    )
  )
    return "浏览器未保留正文";
  if (/evicted/i.test(message)) return "浏览器已清理正文";
  if (/aborted|cancel/i.test(message)) return "读取取消";
  if (/closed|destroyed|disconnected/i.test(message)) return "页面或会话已切换";
  if (error instanceof SyntaxError) return "非预期格式";
  return "读取出错";
}

function results(view) {
  const findings = new Map();
  let exposed = false;
  let verified = 0;
  const interrupted = [];
  function report(group, record, reason) {
    if (group === "请求命中" || group === "回包命中") exposed = true;
    const row = [group, record.kind, record.status ?? 0, record.phase(), reason].join(" ");
    findings.set(row, (findings.get(row) ?? 0) + 1);
  }
  function missing(record) {
    if (record.phase.moving() && record.aborted()) interrupted.push(record);
    else report("未收到响应", record, "没有响应头");
  }
  function confirm() {
    let old = 0;
    for (const record of interrupted) {
      if (record.hasHeaders || !record.phase.old()) report("无法核对", record, "未证实旧文档取消");
      else old++;
    }
    if (old) console.info("同意前核对", view, "旧文档取消，无响应头", old);
    for (const [row, count] of findings) console.error("同意前核对", view, row, count);
    check(!exposed, "同意前发现联系方式、图片地址或图片凭据");
    check(!findings.size, "同意前存在未核对完成的响应，无法判为通过");
    check(verified > 0, "同意前未读到实际接口响应");
  }
  return { report, confirm, missing, accepted: () => verified++ };
}

function isRedirect(record, headers) {
  // 浏览器只暴露跳转目标。仅入口和头像跳转允许无实体，不把资料、关系或设置的异常重定向当成成功。
  return (
    ["入口", "头像"].includes(record.kind) &&
    [301, 302, 303, 307, 308].includes(record.status) &&
    !!headers.location &&
    !headers["content-type"]?.includes("json") &&
    Number(headers["content-length"] ?? 0) === 0
  );
}

async function inspect(reply, record, peer, summary) {
  try {
    const response = await reply;
    if (!response) return summary.missing(record);
    record.hasHeaders = true;
    record.status = response.status();
    const headers = response.headers();
    const location = sensitive(headers.location ?? "", peer);
    if (location) return summary.report("回包命中", record, location);
    if (isRedirect(record, headers)) return;
    const bytes = await response.body();
    if (!bytes.length && [204, 205, 304].includes(record.status)) return;
    if (peer.codes.some(({ bytes: pattern }) => bytes.includes(pattern)))
      return summary.report("回包命中", record, "图片内容");
    const text = bytes.toString("utf8");
    const json = headers["content-type"]?.includes("json");
    const found =
      sensitive(text, peer) ?? (json && sensitive(JSON.stringify(JSON.parse(text)), peer));
    if (found) return summary.report("回包命中", record, found);
    if (!json && !(record.kind === "头像" && headers["content-type"]?.startsWith("image/")))
      return summary.report("无法核对", record, "非预期类型");
    summary.accepted();
  } catch (error) {
    summary.report("无法核对", record, failure(error));
  }
}

function tasks(summary) {
  const pending = new Map();
  function track(record, job) {
    pending.set(record, job);
    job.finally(() => pending.delete(record));
  }
  async function complete() {
    let timeout;
    try {
      await Promise.race([
        Promise.all(pending.values()),
        new Promise((resolve) => {
          timeout = setTimeout(resolve, 20000);
        }),
      ]);
      for (const record of pending.keys()) summary.report("无法核对", record, "在途超时");
      summary.confirm();
    } finally {
      clearTimeout(timeout);
    }
  }
  return { track, complete };
}

// 只有原页发起、主框架导航期间明确被取消且未回任何响应头的请求，才单列为旧文档取消。
function phases(page) {
  let version = 0;
  let target;
  const start = (req) => {
    if (req.isNavigationRequest() && req.frame() === page.mainFrame())
      target = req.url().split("#")[0];
  };
  const done = (frame) => {
    if (target && frame === page.mainFrame() && target === frame.url().split("#")[0]) {
      version++;
      target = undefined;
    }
  };
  function describe(previous) {
    const initial = version;
    const moving = !!target;
    const phase = () => {
      if (version !== initial || moving || target) return "导航交叠";
      return previous ? "前序在途" : "本页";
    };
    phase.moving = () => !moving && !previous && (!!target || version > initial);
    phase.old = () => !moving && !previous && version > initial;
    return phase;
  }
  page.on("framenavigated", done);
  return { start, describe, stop: () => page.off("framenavigated", done) };
}

function describeRequest(request, phase, reply) {
  return {
    kind: kind(new URL(request.url()).pathname),
    phase: phase.describe(!!reply),
    hasHeaders: !!reply,
    aborted: () => request.failure()?.errorText === "net::ERR_ABORTED",
  };
}

export function beforeApproval(page, peer, view) {
  const summary = results(view);
  const wait = tasks(summary);
  const phase = phases(page);
  const seen = new WeakMap();
  function observe(request, reply) {
    if (seen.has(request)) {
      if (reply) seen.get(request).hasHeaders = true;
      return;
    }
    const url = new URL(request.url());
    const record = describeRequest(request, phase, reply);
    seen.set(request, record);
    const found = sensitive(url.href, peer);
    if (found) summary.report("请求命中", record, found);
    if (url.origin !== site || !url.pathname.startsWith("/api/")) return;
    inspectInput(request, peer, summary, record);
    wait.track(record, inspect(reply ?? request.response(), record, peer, summary));
  }
  const started = (request) => {
    phase.start(request);
    observe(request);
  };
  const delivered = (response) => observe(response.request(), response);
  page.on("request", started);
  page.on("response", delivered);
  return async () => {
    page.off("request", started);
    page.off("response", delivered);
    try {
      await wait.complete();
    } finally {
      phase.stop();
    }
  };
}

export async function protectedViews(readers, action) {
  const checks = readers.map(([reader, owner, stage]) => beforeApproval(reader.page, owner, stage));
  async function confirm() {
    const statuses = await Promise.allSettled(checks.map((verify) => verify()));
    const failed = statuses.find((row) => row.status === "rejected");
    if (failed) throw failed.reason;
  }
  let completion;
  const finish = () => (completion ??= confirm());
  const [result] = await Promise.allSettled([Promise.resolve().then(() => action(finish))]);
  await finish();
  if (result.status === "rejected") throw result.reason;
  return result.value;
}
