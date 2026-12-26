import { randomUUID } from "node:crypto";
import { assert, register, step } from "./http.mjs";

const examples = [
  ["hackathon", "灯塔造物赛", "approval", "schedule checkin team board contest", "items judges"],
  ["academy", "风筝学院体验日", "roster", "schedule checkin", "items"],
  ["academic", "山海观测研讨会", "open", "schedule checkin", "items item_id"],
  ["forum", "萤火圆桌", "approval", "schedule checkin", "items"],
  ["casual", "纸桥游园会", "open", "checkin tasks lottery", "tasks prizes"],
  ["custom", "街角散步", "open", "", ""],
];

async function call(actor, path, method = "GET", expected = 200, body) {
  const { status, data } = await actor.request(path, { method, body });
  assert(status === expected, `模板与复制检查：${method} 应返回 ${expected}，实际 ${status}`);
  return data;
}

function assertLinks(boards, template) {
  const ids = new Map(boards.map((row) => [row.kind, row.id]));
  const check = (kind, key, other) => {
    const board = boards.find((b) => b.kind === kind);
    assert(
      ids.has(other) && board?.links[key] === ids.get(other),
      "模板或复制的板块连接指向了错误对象",
    );
  };
  if (template === "hackathon") {
    check("board", "teams", "team");
    check("contest", "entries", "board");
  }
  if (template === "academic") check("checkin", "sessions", "schedule");
  if (template === "casual") {
    check("lottery", "attendees", "checkin");
    check("lottery", "completions", "tasks");
  }
  for (const { links } of boards) {
    for (const id of Object.values(links))
      assert(
        boards.some((b) => b.id === id),
        "多出指向别场的连接",
      );
  }
}

function draft(template_id, title) {
  return {
    template_id,
    title,
    request_id: randomUUID(),
    description: "联调用虚构活动",
    location: "云杉工坊",
    starts_at: new Date(Date.now() + 86_400_000).toISOString(),
    ends_at: new Date(Date.now() + 90_000_000).toISOString(),
    organizer_name: "联调主办方",
  };
}

async function verifyExample(host, [template, title, join, kinds, missing]) {
  const body = draft(template, title);
  const event = await call(host, "/api/events", "POST", 201, body);
  const again = await call(host, "/api/events", "POST", 201, body);
  assert(
    event.id === again.id && event.join_policy === join && event.status === "draft",
    "重试重复创建或入场方式错误",
  );
  const path = "/api/events/" + event.id;
  const setup = await call(host, path + "/setup");
  assert(setup.state === "ready" && setup.template_id === template, "未完成模板初始化");
  const types = setup.activities
    .map((row) => row.kind)
    .sort()
    .join(" ");
  assert(types === kinds.split(" ").sort().join(" "), "模板板块与对应场景不一致");
  const issues = setup.issues
    .map((row) => row.field)
    .sort()
    .join(" ");
  assert(issues === missing.split(" ").sort().join(" "), "缺项未准确提示");
  assertLinks(setup.activities, template);
  const phases = await call(host, path + "/phases");
  assert(phases.template_id === template && phases.phases.length === 5, "模板的五个时段有误");
  if (missing) await call(host, path + "/publish", "POST", 409);
  return { event, path, setup };
}

async function addSourceQuestion(host, path) {
  const question = {
    id: "topic",
    kind: "short_text",
    label: "希望讨论什么",
    required: true,
    active: true,
  };
  await call(host, path + "/roster/form", "PUT", 200, {
    version: 0,
    enabled: true,
    questions: [question],
  });
  return question.id;
}

async function verifyCopy(host, outsider, source) {
  const { event, path, setup } = source;
  const questionId = await addSourceQuestion(host, path);
  const endpoint = path + "/duplicate?request_id=" + randomUUID();
  await call(outsider, endpoint, "POST", 404);
  const [copy, retry] = await Promise.all([
    call(host, endpoint, "POST", 201),
    call(host, endpoint, "POST", 201),
  ]);
  assert(copy.id === retry.id && copy.id !== event.id, "复制重试生成第二份或沿用了旧编号");
  assert(
    copy.code === null && copy.status === "draft" && copy.member_count === 0,
    "旧凭据或成员未清空",
  );
  assert(
    !copy.info.starts_at && !copy.info.ends_at && !copy.settings.poster_id,
    "时间或海报未清空",
  );
  const fresh = "/api/events/" + copy.id;
  const boards = (await call(host, fresh + "/setup")).activities;
  assert(boards.length === setup.activities.length, "复制缺少配置");
  assert(
    boards.every((row) => !setup.activities.some((old) => old.id === row.id)),
    "仍使用旧板块",
  );
  assertLinks(boards, "hackathon");
  const { form } = await call(host, fresh + "/roster/form");
  assert(form.version === 1 && form.questions[0].id === questionId, "报名题目复制不完整");
  const answers = await call(host, fresh + "/roster/form/answers?version=1");
  assert(answers.items.length === 0, "新场不应带答案");
  await call(outsider, fresh + "/setup", "GET", 404);
}

async function closeAndPublish(host, { path, setup }) {
  const { items } = await call(host, path + "/activities");
  for (const id of new Set(setup.issues.map((row) => row.activity_id))) {
    const target = items.find((board) => board.id === id);
    await call(host, path + "/activities/" + id, "PATCH", 200, {
      version: target.version,
      open: false,
    });
  }
  const ready = await call(host, path + "/setup");
  assert(!ready.issues.length, "已关闭的板块不应阻止发布");
  const opened = await call(host, path + "/publish", "POST");
  assert(opened.status === "published" && opened.code, "未能发布已修好的模板");
  await call(host, path + "/setup/resume", "POST", 409);
}

export async function verifyDraftSetups(outsider) {
  const host = await register("preset-maker", "联调模板主办方");
  const studios = [];
  for (const row of examples) studios.push(await verifyExample(host, row));
  step("六种模板的报名方式、五段、缺项和新板块连接逐场通过");
  await verifyCopy(host, outsider, studios[0]);
  await closeAndPublish(host, studios[3]);
  step("并发复制同一份草稿，重建板块连接与报名题，关闭缺项后能发布");
}
