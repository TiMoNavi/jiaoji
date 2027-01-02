import { randomUUID } from "node:crypto";
import { send } from "./registration-client.mjs";

// 日志只保留固定的步骤和状态差异，绝不附带请求体、响应正文、地址或原始异常。
export async function section(label, work) {
  try {
    return await work();
  } catch (error) {
    const status = /应返回 \d{3}，收到 (?:\d{3}|无状态)$/.exec(error?.message)?.[0];
    const detail = error instanceof OnsiteFailure ? error.message : status;
    throw new OnsiteFailure(label + (detail ? "，" + detail : "未通过"));
  }
}

class OnsiteFailure extends Error {}

export function verify(condition, reason) {
  if (!condition) throw new OnsiteFailure(reason);
}

export function configureRole(event, operator, actor, duties) {
  return send(operator, event.path + "/members/" + actor.id + "/duties", "PUT", 204, { duties });
}

export async function create(room, kind, options = {}) {
  const root = room.path + "/activities";
  const result = await section("新建 " + kind, () =>
    send(room.admin, root, "POST", 201, { kind, ...options }),
  );
  verify(result?.id && result.kind === kind, "没有建成指定板块");
  return { id: result.id, path: root + "/" + result.id, root, kind, version: result.version };
}

export async function edit(actor, board, changes) {
  const result = await send(actor, board.path, "PATCH", 200, {
    version: board.version,
    ...changes,
  });
  verify(result.id === board.id && result.version > board.version, "板块版本没有更新");
  board.version = result.version;
  return result;
}

export async function view(actor, board) {
  const { items } = await send(actor, board.root);
  const result = items.find((item) => item.id === board.id);
  verify(result?.kind === board.kind, "没有读到本场的指定板块");
  return result.data;
}

export async function act(actor, board, action, input, expected = 200, requestId = randomUUID()) {
  const result = await section(board.kind + " 操作 " + action, () =>
    send(actor, board.path + "/actions", "POST", expected, {
      action,
      input,
      request_id: requestId,
    }),
  );
  if (expected !== 200) return result;
  verify(result?.id === board.id, "操作没有返回原板块");
  return result.data;
}
