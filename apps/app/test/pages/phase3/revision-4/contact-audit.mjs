/** 被动核对同意前的请求和回包。只保留类别、状态码与计数，不记录地址、表单和正文。 */
import { check, mockLogin, site } from "../../invitation-live-api.mjs";
import { deliveryIssue, profileSurface } from "./contact-delivery.mjs";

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

function address(text, peer) {
  return /(?:@|%40)demo\.invalid/i.test(text) ? "示意文字" : sensitive(text, peer);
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

// 同一窗口、同一身份阶段、同址且在原请求之后真正发起的 GET，核对完正文才可作证。
function cancellations(view, report, returned) {
  const pending = [];
  const checked = new Map();
  const replacement = (record) => {
    if (!record.key || record.previous) return;
    const latest = checked.get(record.key);
    if (!latest || record.order > latest.order) checked.set(record.key, record);
  };
  function confirm() {
    const counts = new Map();
    for (const record of pending) {
      const next = checked.get(record.key);
      if (record.hasHeaders) report("无法核对", record, "存在响应头但缺少正文");
      else if (!record.cancelled) report("未收到响应", record, "未证实浏览器取消");
      else if (!record.key || !next || next.order <= record.order)
        report("未收到响应", record, "无后续同址核验");
      else if (record.login && (!next.redirect || !returned()))
        report("未收到响应", record, "未核实回跳身份");
      else {
        const stage = record.login
          ? "已核实回跳身份"
          : record.phase.old()
            ? "已换页，同址已核对"
            : "本页同址已核对";
        const name = record.kind + " " + stage;
        counts.set(name, (counts.get(name) ?? 0) + 1);
      }
    }
    for (const [name, count] of counts)
      console.info("同意前核对", view, "明确取消，无响应头", name, count);
  }
  return { replacement, confirm, missing: (record) => pending.push(record) };
}

function results(view, returned) {
  const findings = new Map();
  let exposed = false;
  let verified = 0;
  function report(group, record, reason) {
    if (group === "请求命中" || group === "回包命中") exposed = true;
    const row = [group, record.kind, record.status ?? 0, record.phase(), reason].join(" ");
    findings.set(row, (findings.get(row) ?? 0) + 1);
  }
  const cancelled = cancellations(view, report, returned);
  const steps = [];
  function accepted(record) {
    if (record.redirect) steps.push(record);
    else verified++;
    if (record.status === 200 || record.redirect) cancelled.replacement(record);
  }
  function confirm() {
    const valid = (!steps.length && !returned()) || verifyNavigation(view, steps, returned());
    cancelled.confirm();
    for (const [row, count] of findings) console.error("同意前核对", view, row, count);
    check(!exposed, "同意前发现联系方式、图片地址或图片凭据");
    check(!findings.size, "同意前存在未读完或不符合授权的响应，无法判为通过");
    check(valid, "未证实模拟入口、回跳目标和原账号");
    if (!verified) console.error("附加核对", view, "没有已核实的接口正文");
    check(verified > 0, "同意前未读到实际接口响应");
  }
  return { report, confirm, missing: cancelled.missing, accepted };
}

function verifyNavigation(view, steps, returned) {
  const entered = steps.find((item) => item.login);
  const completed = steps.find((item) => item.callback);
  const valid = returned && entered && completed && completed.order > entered.order;
  console.info(
    "同意前核对",
    view,
    "模拟入口导航 303，仅核目的与身份，浏览器未提供正文",
    steps.length,
  );
  return valid;
}

// 代理会将本地模拟入口和回跳包装成分块的文字 303，浏览器不向脚本提供跳转正文。
function isRedirect(record, headers, peer) {
  if (!headers.location || /json|image\//i.test(headers["content-type"] ?? "")) return false;
  const target = new URL(headers.location, site);
  if (target.username || target.password) return false;
  if (record.login) return record.status === 303 && target.origin + target.pathname === mockLogin;
  if (record.callback) return record.status === 303 && target.href === site + peer.path;
  return (
    record.kind === "头像" &&
    record.status === 302 &&
    target.href === site + "/avatars/default-circle.png" &&
    !headers["content-type"] &&
    !headers["transfer-encoding"] &&
    !headers["content-encoding"] &&
    [undefined, "0"].includes(headers["content-length"])
  );
}

function checkLength(bytes, headers, record, summary) {
  if (headers["content-encoding"] || headers["content-length"] === undefined) return;
  if (bytes.length !== Number(headers["content-length"]))
    summary.report("无法核对", record, "响应长度不符");
}

async function inspect(reply, record, peer, summary) {
  try {
    const response = await reply;
    if (!response) return summary.missing(record);
    record.hasHeaders = true;
    record.status = response.status();
    const headers = response.headers();
    const location = address(headers.location ?? "", peer);
    if (location) return summary.report("回包命中", record, location);
    if (isRedirect(record, headers, peer)) {
      if (record.login || record.callback) {
        record.redirect = true;
        summary.accepted(record);
      }
      return;
    }
    const bytes = await response.body();
    checkLength(bytes, headers, record, summary);
    if (!bytes.length && [204, 205, 304].includes(record.status)) return;
    if (!bytes.length) return summary.report("无法核对", record, "缺少响应正文");
    if (peer.codes.some(({ bytes: pattern }) => bytes.includes(pattern)))
      return summary.report("回包命中", record, "图片内容");
    const text = bytes.toString("utf8");
    const json = headers["content-type"]?.includes("json");
    const hit = sensitive(text, peer);
    if (hit) return summary.report("回包命中", record, hit);
    const parsed = json && JSON.parse(text);
    const found = json && sensitive(JSON.stringify(parsed), peer);
    if (found) return summary.report("回包命中", record, found);
    const issue = json && deliveryIssue(parsed, record, peer);
    if (issue) return summary.report("面板不符", record, issue);
    if (!json && !(record.kind === "头像" && headers["content-type"]?.startsWith("image/")))
      return summary.report("无法核对", record, "非预期类型");
    summary.accepted(record);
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
  let audience = 0;
  let target;
  const start = (req) => {
    if (new URL(req.url()).pathname === "/api/auth/callback") audience++;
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
    phase.old = () => !moving && !previous && version > initial;
    return phase;
  }
  page.on("framenavigated", done);
  return { start, describe, scope: () => audience, stop: () => page.off("framenavigated", done) };
}

function describeRequest(request, phase, previous, order) {
  const url = new URL(request.url());
  const navigation =
    request.method() === "GET" &&
    request.resourceType() === "document" &&
    request.isNavigationRequest();
  const login = url.pathname === "/api/auth/login" && navigation;
  const get = request.method() === "GET" && (!url.pathname.startsWith("/api/auth/") || login);
  return {
    kind: kind(url.pathname),
    event: url.searchParams.get("event_id"),
    phase: phase.describe(previous),
    hasHeaders: previous,
    previous,
    order,
    login,
    callback: url.pathname === "/api/auth/callback" && navigation,
    key: get ? [phase.scope(), request.resourceType(), url.href].join(" ") : undefined,
  };
}

// request.response() 可能先于 requestfailed 反映取消。只以同一请求对象的最终事件作证。
function monitor(page, seen, add, summary) {
  let collecting = true;
  const response = (reply) => {
    const request = reply.request();
    const active = seen.get(request);
    if (!active) {
      if (collecting) add(request, reply);
      return;
    }
    active.record.hasHeaders = true;
    active.resolve(reply);
  };
  const finish = (request, failed) => {
    const active = seen.get(request);
    if (!active) return;
    if (active.record.hasHeaders) {
      if (failed) summary.report("无法核对", active.record, "响应中断");
      return;
    }
    active.record.cancelled = failed && request.failure()?.errorText === "net::ERR_ABORTED";
    active.resolve(request.response());
  };
  const failed = (request) => finish(request, true);
  const completed = (request) => finish(request, false);
  page.on("response", response);
  page.on("requestfailed", failed);
  page.on("requestfinished", completed);
  return {
    end: () => {
      collecting = false;
    },
    close() {
      page.off("response", response);
      page.off("requestfailed", failed);
      page.off("requestfinished", completed);
    },
  };
}

export function beforeApproval(page, peer, view, returned = () => false, reader = {}) {
  const summary = results(view, returned);
  const wait = tasks(summary);
  const phase = phases(page);
  const seen = new WeakMap();
  let sequence = 0;
  function observe(request, reply) {
    const url = new URL(request.url());
    const record = describeRequest(request, phase, !!reply, ++sequence);
    record.viewer = reader.id ?? (phase.scope() ? reader.afterLogin : undefined);
    record.surface = profileSurface(url, peer);
    const found = address(url.href, peer);
    if (found) summary.report("请求命中", record, found);
    if (url.origin !== site || !url.pathname.startsWith("/api/")) return;
    inspectInput(request, peer, summary, record);
    const { resolve, promise } = Promise.withResolvers();
    seen.set(request, { record, resolve });
    wait.track(record, inspect(reply ?? promise, record, peer, summary));
  }
  const replies = monitor(page, seen, observe, summary);
  const started = (request) => {
    phase.start(request);
    observe(request);
  };
  page.on("request", started);
  return async () => {
    page.off("request", started);
    replies.end();
    try {
      await wait.complete();
    } finally {
      replies.close();
      phase.stop();
    }
  };
}

export async function protectedViews(readers, action) {
  const checks = readers.map(([reader, owner, stage, returned]) =>
    beforeApproval(reader.page, owner, stage, returned, reader),
  );
  async function confirm() {
    const statuses = await Promise.allSettled(checks.map((verify) => verify()));
    const failed = statuses.find((row) => row.status === "rejected");
    if (failed) throw failed.reason;
  }
  let completion;
  const finish = () => (completion ??= confirm());
  const [result] = await Promise.allSettled([Promise.resolve().then(() => action(finish))]);
  // 先收齐两个窗口的核对结果。页面操作若已报错，仍保留第一处的错误类型和行号。
  const [audit] = await Promise.allSettled([finish()]);
  if (result.status === "rejected") throw result.reason;
  if (audit.status === "rejected") throw audit.reason;
  return result.value;
}
