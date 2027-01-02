// 断言只打印动作名和状态。邀请路径、请求体、响应及传输错误都可能含私人内容。
export function check(ok, message) {
  if (!ok) throw new Error(message);
}

function operation(path) {
  if (path.startsWith("/api/invites/")) return "报名";
  const segment = path.split("?")[0].split("/").at(-1);
  const known = [
    "events",
    "publish",
    "members",
    "duties",
    "activities",
    "actions",
    "code",
    "duplicate",
    "roster",
    "credentials",
    "import",
    "claim",
    "approve",
    "reject",
    "form",
    "mine",
    "draft",
    "submit",
    "answers",
  ];
  return known.includes(segment) ? segment : "本场记录";
}

export async function send(actor, path, method = "GET", expected = 200, body, inviteCode) {
  const action = `${method} ${operation(path)}`;
  let response;
  try {
    response = await actor.request(path, { method, body, inviteCode });
  } catch {
    throw new Error(action + " 请求未完成，请检查本机网关后重试");
  }
  const actual = Number.isInteger(response?.status) ? response.status : "无状态";
  check(actual === expected, `${action} 应返回 ${expected}，收到 ${actual}`);
  return response.data;
}

export async function draft(host, title, policy, { durationHours = 1 } = {}) {
  const start = Date.now() + 3_600_000;
  const data = await send(host, "/api/events", "POST", 201, {
    title: "折页工坊 · " + title,
    description: "仅本机测试使用的虚构场次",
    location: "折页小屋",
    organizer_name: "联调主办方",
    starts_at: new Date(start).toISOString(),
    ends_at: new Date(start + durationHours * 3_600_000).toISOString(),
    join_policy: policy,
  });
  check(data?.id && data.status === "draft", "建场后没有取得草稿");
  return { host, id: data.id, path: "/api/events/" + data.id, policy };
}

export async function publish(event) {
  const data = await send(event.host, event.path + "/publish", "POST");
  check(data?.code && data.join_policy === event.policy, "活动未发布或报名方式不符");
  return { ...event, code: data.code };
}

export async function join(event, actor, outcome) {
  const status = typeof outcome === "number" ? outcome : 200;
  const data = await send(actor, "/api/invites/" + event.code + "/join", "POST", status);
  if (status === 200) check(data.state === outcome, "报名状态不符");
}

export function changeMember(event, person, action, status = 204) {
  return send(event.host, event.path + "/members/" + person.id, "PATCH", status, { action });
}

export async function member(event, person, state, duties = []) {
  const { items } = await send(event.host, event.path + "/members");
  const found = items.filter((item) => item.user_id === person.id);
  if (!state) check(found.length === 0, "未获准报名的人出现在本场名单中");
  else {
    const [row] = found;
    check(found.length === 1 && row.state === state, "本场成员状态或数量不符");
    check(row.role === "member", "参与者不能成为本场创建者");
    check(
      row.duties.length === duties.length && duties.every((duty) => row.duties.includes(duty)),
      "本场职责与核验或任免结果不符",
    );
  }
  await send(person, event.path + "/activities", "GET", state === "active" ? 200 : 404);
}
