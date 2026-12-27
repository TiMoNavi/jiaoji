import { setTimeout as pause } from "node:timers/promises";
import { send } from "./registration-client.mjs";

const titles = new Map([
  ["export_ending", "活动将在 24 小时内结束，请按需导出报名资料"],
  ["approval", "你的报名状态有更新"],
  ["announcement", "活动有新公告"],
  ["schedule", "活动日程有调整"],
  ["phase", "活动已切换时段"],
  ["team_request", "你收到了一条入队申请"],
  ["team_result", "你的入队申请有更新"],
  ["introduction", "你收到了一条介绍请求"],
  ["introduction_result", "你的介绍请求有更新"],
  ["report_result", "你的举报有处理结果"],
  [null, "活动权限已变更，请联系主办方。"],
]);
const failures = {
  expired: "这条通知的内容已失效，请回活动查看最新信息。",
  forbidden: "你目前无权查看这项内容，请联系主办方。",
};
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

class InboxError extends Error {}

export function ensure(ok, message) {
  if (!ok) throw new InboxError(message);
}

// 仅保留本地断言和数字状态。URL、输入文字、响应、任何底层异常都不能拼进日志。
export async function runStep(label, task) {
  try {
    return await task();
  } catch (error) {
    const status = /应返回 (\d{3})，收到 (\d{3}|无状态)$/.exec(error?.message);
    const reason =
      error instanceof InboxError
        ? error.message
        : status
          ? "应返回 " + status[1] + "，收到 " + status[2]
          : "请求失败或响应不完整，请检查联调网关";
    throw new InboxError("站内通知（" + label + "）" + reason);
  }
}

function fields(row, keys) {
  ensure(
    row &&
      typeof row === "object" &&
      Object.keys(row).length === keys.length &&
      keys.every((key) => Object.hasOwn(row, key)),
    "响应字段不符，可能夹带了私人内容",
  );
}

function instant(value) {
  return (
    typeof value === "string" &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value
  );
}

function validateItem(item) {
  fields(item, ["id", "kind", "title", "occurred_at", "read_at"]);
  ensure(typeof item.id === "string" && uuid.test(item.id), "消息编号不符");
  ensure(titles.has(item.kind) && titles.get(item.kind) === item.title, "消息标题不是固定提示");
  ensure(
    instant(item.occurred_at) && (item.read_at === null || instant(item.read_at)),
    "消息时间不符",
  );
}

async function readPrivate(actor, path) {
  const response = await actor.request(path, { method: "GET" });
  const code = Number.isInteger(response?.status) ? response.status : "无状态";
  ensure(code === 200, "读取通知应返回 200，收到 " + code);
  const cache = response.headers?.get("cache-control") ?? "";
  ensure(/(?:^|,)\s*no-store\s*(?:,|$)/i.test(cache), "通知可能被浏览器缓存");
  return response.data;
}

async function page(actor, root, query = "?limit=50") {
  const result = await readPrivate(actor, root + query);
  fields(result, ["items", "unread_count", "next_cursor"]);
  ensure(Array.isArray(result.items), "收件箱不是列表");
  result.items.forEach(validateItem);
  const ids = new Set(result.items.map((item) => item.id));
  ensure(ids.size === result.items.length, "同一通知重复出现");
  return result;
}

function compare(known, current, masked, mark) {
  const kind = masked && known.kind !== "approval" ? null : known.kind;
  ensure(
    current.kind === kind && current.occurred_at === known.occurred_at,
    "历史通知未被正确遮挡或已被改写",
  );
  if (mark && known.read_at === null) {
    ensure(current.read_at !== null, "标记已读未生效");
    known.read_at = current.read_at;
  }
  ensure(current.read_at === known.read_at, "已读状态串到其他人、活动或消息");
}

// 每场只生成少量通知。核对全部旧消息与新消息，不能只找一条匹配的就算通过。
async function inspect(box, root, mark) {
  const { items, unread_count, next_cursor } = await page(box.actor, root);
  ensure(next_cursor === null, "出现计划外的大量通知");
  ensure(unread_count === items.filter((item) => item.read_at === null).length, "未读数与列表不符");
  const fresh = [];
  for (const item of items) {
    const known = box.items.get(item.id);
    if (!known) fresh.push(item);
    else compare(known, item, box.masked, mark === "all" || mark === item.id);
  }
  ensure(items.length - fresh.length === box.items.size, "已有通知丢失");
  return fresh;
}

async function open(box, event, item, kind, source, version) {
  const result = await readPrivate(box.actor, event.path + "/notifications/" + item.id + "/open");
  fields(result, ["status", "target"]);
  ensure(result.status === "available", "有效目标未能打开");
  fields(result.target, ["kind", "event_id", "target_id", "version"]);
  const actual = result.target;
  ensure(
    uuid.test(source) &&
      actual.kind === kind &&
      actual.event_id === event.id &&
      actual.target_id === source,
    "通知目标、类型或场次不符",
  );
  // 介绍以发生时间的毫秒值作为版本，其余通知用各自业务的公开版本。
  const expected = version ?? Date.parse(item.occurred_at);
  ensure(
    Number.isSafeInteger(expected) && expected > 0 && actual.version === expected,
    "通知目标版本不符",
  );
}

async function receive(state, box, kind, source, version) {
  const { root, event, clock } = state;
  for (let attempt = 0; attempt < clock.attempts; attempt++) {
    if (attempt) await clock.pause(350);
    const fresh = await inspect(box, root);
    if (!fresh.length) continue;
    ensure(fresh.length === 1, "出现重复或额外投递");
    const [item] = fresh;
    ensure(item.kind === kind && item.read_at === null, "新通知类型或未读状态不符");
    await open(box, event, item, kind, source, version);
    box.items.set(item.id, { ...item });
    return item.id;
  }
  throw new InboxError("等待投递超时，请检查消息消费与收件人资格");
}

// 第一场由主办方直接发布，未改过结束时间。后台每分钟检查一次。
export async function verifyEndingReminder(host, member, id, clock = { pause, attempts: 76 }) {
  const event = { id, path: "/api/events/" + id };
  const root = event.path + "/notifications";
  for (let attempt = 0; attempt < clock.attempts; attempt++) {
    if (attempt) await clock.pause(1000);
    const incoming = await page(host, root);
    ensure(incoming.next_cursor === null, "结束提醒所在的收件箱超出预计数量");
    const items = incoming.items.filter((item) => item.kind === "export_ending");
    if (!items.length) continue;
    ensure(items.length === 1 && !items[0].read_at, "结束提醒重复投递或已读");
    await open({ actor: host }, event, items[0], "export_ending", id, 1);
    const other = await page(member, root);
    ensure(
      other.next_cursor === null && !other.items.some((item) => item.kind === "export_ending"),
      "普通成员不应收到导出提醒",
    );
    await send(member, root + "/" + items[0].id + "/open", "GET", 404);
    return;
  }
  throw new InboxError("等待结束前导出提醒超时，请检查定时任务和站内通知");
}

async function unchanged(box, root, mark) {
  ensure(!(await inspect(box, root, mark)).length, "出现误投或重复投递");
}

async function collect(state, kind, actors, source, version) {
  const { boxes, root } = state;
  ensure(actors.length && actors.every((actor) => boxes.has(actor)), "缺少预期收件人");
  const ids = await Promise.all(
    actors.map((actor) => receive(state, boxes.get(actor), kind, source, version)),
  );
  ensure(new Set(ids).size === ids.length, "不同人的通知编号重复");
  await Promise.all(
    [...boxes.values()]
      .filter((box) => !actors.includes(box.actor))
      .map((box) => unchanged(box, root)),
  );
  // 包括公告的另一名合法收件人，也不能拿别人的消息编号打开或标记。
  const other = [...boxes.keys()].find((actor) => actor !== actors[0]);
  if (other) {
    await send(other, root + "/" + ids[0] + "/open", "GET", 404);
    await send(other, root + "/" + ids[0] + "/read", "POST", 404);
  }
  return ids[0];
}

async function blocked(root, actor, id, status) {
  const data = await readPrivate(actor, root + "/" + id + "/open");
  fields(data, ["status", "message"]);
  ensure(data.status === status && data.message === failures[status], "失效或无权提示不符");
}

async function pagination(box, root) {
  const first = await page(box.actor, root, "?limit=2");
  ensure(first.items.length === 2 && first.next_cursor === first.items[1].id, "首屏或游标不符");
  const next = await page(box.actor, root, "?limit=50&cursor=" + first.next_cursor);
  const expected = [...box.items.values()];
  const count = expected.filter((item) => !item.read_at).length;
  ensure(
    first.unread_count === count && next.unread_count === count && next.next_cursor === null,
    "翻页后未读数或游标不符",
  );
  const seen = new Set();
  for (const item of [...first.items, ...next.items]) {
    const known = box.items.get(item.id);
    ensure(known && !seen.has(item.id), "翻页出现重复或无关通知");
    compare(known, item, box.masked, false);
    seen.add(item.id);
  }
  ensure(seen.size === expected.length, "翻页遗漏通知");
}

export function createInbox(event, actors, clock = { pause, attempts: 60 }) {
  const root = event.path + "/notifications";
  const boxes = new Map(actors.map((actor) => [actor, { actor, items: new Map(), masked: false }]));
  async function verify(actor, mark) {
    await Promise.all(
      [...boxes.values()].map((box) =>
        unchanged(box, root, actor === box.actor ? mark : undefined),
      ),
    );
  }
  return {
    root,
    collect: (...args) => collect({ boxes, event, root, clock }, ...args),
    blocked: (...args) => blocked(root, ...args),
    mask(actor) {
      boxes.get(actor).masked = true;
    },
    verify: () => verify(),
    pages: (actor) => pagination(boxes.get(actor), root),
    async read(actor, id) {
      await send(actor, root + "/" + id + "/read", "POST", 204);
      await verify(actor, id);
    },
    async readAll(actor) {
      await send(actor, root + "/read-all", "POST", 204);
      await verify(actor, "all");
    },
  };
}
