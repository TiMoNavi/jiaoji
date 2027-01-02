import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { check as assert, send as call } from "./registration-client.mjs";
import { verifyLegacyActivities } from "./preset-legacy.mjs";
import { verifySchedule } from "./preset-visibility.mjs";

const competition = [
  "hackathon",
  "灯塔造物赛",
  "approval",
  "schedule checkin team board contest",
  "schedule.items contest.judges",
  "board.teams.team contest.entries.board",
];
const academic = [
  "academic",
  "山海观测研讨会",
  "approval",
  "schedule checkin",
  "schedule.items checkin.item_id",
  "checkin.sessions.schedule",
];
const forum = ["forum", "萤火圆桌", "approval", "schedule checkin", "schedule.items"];
const examples = [
  competition,
  ["academy", "风筝学院体验日", "roster", "schedule checkin", "schedule.items"],
  academic,
  forum,
  ["casual", "纸桥游园会", "open", "checkin"],
  ["sharing_session", "城市声音分享会", "open", "checkin"],
  ["custom", "街角散步", "open", ""],
];

function assertLinks(boards, expected) {
  const kinds = new Map(boards.map((row) => [row.id, row.kind]));
  const links = boards.flatMap(({ kind, links }) =>
    Object.entries(links).map(([field, id]) => {
      assert(kinds.has(id), "板块指向了其他活动");
      return [kind, field, kinds.get(id)].join(".");
    }),
  );
  assert(links.sort().join(" ") === expected, "模板或复制的板块连接不符");
}

function draft([template_id, title], changes) {
  return {
    template_id,
    title,
    request_id: randomUUID(),
    location: "地点待定",
    time_pending: true,
    ...changes,
  };
}

function assertSetup(setup, [template, , , kinds, missing = "", links = ""]) {
  assert(setup.state === "ready" && setup.template_id === template, "未完成模板初始化");
  const types = setup.activities
    .map((row) => row.kind)
    .sort()
    .join(" ");
  assert(types === kinds.split(" ").sort().join(" "), "模板板块与对应场景不一致");
  assert(
    setup.activities.every((row) => row.open),
    "不应靠关闭板块绕过配置提示",
  );
  const issues = setup.issues
    .map((row) => row.kind + "." + row.field)
    .sort()
    .join(" ");
  assert(issues === missing.split(" ").sort().join(" "), "缺项未准确提示");
  assertLinks(setup.activities, links);
}

async function verifyExample(host, example, changes) {
  const [template, , join, , , links = ""] = example;
  const body = draft(example, changes);
  const event = await call(host, "/api/events", "POST", 201, body);
  const again = await call(host, "/api/events", "POST", 201, body);
  assert(
    event.id === again.id && event.join_policy === join && event.status === "draft",
    "重试重复创建或谁能来默认值错误",
  );
  assert(
    event.info.time_pending === body.time_pending && again.info.time_pending === body.time_pending,
    "草稿或重试丢失了时间待定的选择",
  );
  const path = "/api/events/" + event.id;
  const setup = await call(host, path + "/setup");
  assertSetup(setup, example);
  const phases = await call(host, path + "/phases");
  const count = changes?.competition_entry ? 6 : 5;
  assert(phases.template_id === template && phases.phases.length === count, "模板步骤不符");
  const initial_setup = { expected_user_id: host.id, request_id: body.request_id };
  return { host, event, path, setup, links, initial_setup, pending: body.time_pending };
}

async function supplyRoster({ host, path, initial_setup }) {
  await call(host, path + "/publish", "POST", 409);
  const saved = await call(host, path);
  assert(saved.status === "draft" && saved.code === null, "只限名单时不能空名单发码");
  const content = (student) =>
    Buffer.from("姓名,手机,学号\r\n云杉学员,," + student).toString("base64");
  const packet = {
    initial_setup,
    filename: "名单.csv",
    mapping: { 姓名: "name", 手机: "phone", 学号: "student_id" },
    methods: ["student"],
    informed: true,
    admits: true,
    content: content("S202701"),
  };
  const upload = (body, expected) => call(host, path + "/roster/import", "POST", expected, body);
  await upload({ ...packet, content: content("") }, 422);
  assert((await call(host, path + "/roster")).total === 0, "只有名字的一行进入了名单");
  const result = await upload(packet, 200);
  assert(result.added === 1 && !result.issues.length && result.roster_receipt, "未能导入学号名单");
  return result.roster_receipt;
}

async function publishPreview(studio) {
  const { host, path, event, initial_setup, form_version = 0 } = studio;
  const { template_id, join_policy, info } = event;
  const roster_receipt = join_policy === "roster" ? await supplyRoster(studio) : null;
  const preview = {
    ...initial_setup,
    template_id,
    join_policy,
    info,
    registration: { form_version, roster_receipt },
  };
  const publish = () => call(host, path + "/publish", "POST", 200, preview);
  const live = await publish();
  const retry = await publish();
  assert(live.id === retry.id && live.code === retry.code, "按同一份预览重试改变了活动或邀请码");
  return live;
}

async function publish(studio, guest) {
  const { host, path, event, setup } = studio;
  const live = await publishPreview(studio);
  assert(live.status === "published" && live.code && live.id === event.id, "未取得本场邀请");
  const invitation = await call(guest, "/api/invites/" + live.code);
  assert(
    invitation.join_policy === event.join_policy &&
      invitation.info.description === "" &&
      invitation.info.title === event.info.title &&
      invitation.registration === "open",
    "邀请页的报名、介绍或名称不符",
  );
  const updated = await call(host, path, "PATCH", 200, { subtitle: "欢迎相聚" });
  assert(
    updated.template_id === event.template_id &&
      updated.join_policy === event.join_policy &&
      updated.code === live.code &&
      updated.info.subtitle === "欢迎相聚",
    "编辑已发活动改变了模板、报名或邀请",
  );
  const after = await call(host, path + "/setup");
  assert(
    isDeepStrictEqual(after.activities, setup.activities) &&
      isDeepStrictEqual(after.issues, setup.issues),
    "发布改变了板块或清除了准备提示",
  );
  if (studio.pending) await verifyPending(studio, invitation);
  await call(host, path + "/setup/resume", "POST", 409);
  return live;
}

async function verifyPending({ host, path }, { info }) {
  assert(
    info.time_pending &&
      !info.untimed &&
      !info.starts_at &&
      !info.ends_at &&
      info.location === "地点待定",
    "尚未定时的邀请已经进入现场或补写了地点",
  );
  const plan = await call(host, path + "/phases");
  const before = plan.phases.find((step) => step.period === "before");
  const live = plan.phases.find((step) => step.period === "live");
  assert(
    before &&
      live &&
      plan.current_phase === before.id &&
      !plan.ended &&
      plan.next_at === null &&
      plan.phases.every((phase) => !phase.starts_at && !phase.until),
    "时间待定时应停留在报名中",
  );
  await call(host, path + "/phases/switch", "POST", 409, {
    revision: plan.revision,
    phase_id: live.id,
  });
}

async function addSourceQuestion({ host, path, initial_setup }) {
  const question = {
    id: "topic",
    kind: "short_text",
    label: "希望讨论什么",
    required: true,
    active: true,
  };
  const { form } = await call(host, path + "/roster/form", "PUT", 200, {
    initial_setup,
    version: 0,
    enabled: true,
    questions: [question],
  });
  assert(form.version === 1 && form.questions[0].id === question.id, "原场报名问题没有保存");
  return form;
}

async function verifyCopy(host, outsider, source) {
  const { event, path, setup } = source;
  const original = await addSourceQuestion(source);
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
  assertLinks(boards, source.links);
  const { form } = await call(host, fresh + "/roster/form");
  assert(
    form.version === 1 && isDeepStrictEqual(form.questions, original.questions),
    "报名题目复制不完整",
  );
  const answers = await call(host, fresh + "/roster/form/answers?version=1");
  assert(answers.items.length === 0, "新场不应带答案");
  await call(outsider, fresh + "/setup", "GET", 404);
  return { ...source, form_version: original.version };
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

async function verifyModes(host, guest) {
  for (const competition_entry of ["team", "individual", "either"]) {
    const sample = [...competition];
    if (competition_entry === "individual") {
      sample[3] = "schedule checkin board contest";
      sample[5] = "contest.entries.board";
    }
    const studio = await verifyExample(host, sample, { competition_entry });
    const event = await publish(studio, guest);
    assert(event.info.competition_entry === competition_entry, "参赛方式未保存");
    const { items } = await call(host, studio.path + "/activities");
    const board = items.find((item) => item.kind === "board");
    assert(
      Boolean(board.config.allow_solo) === (competition_entry === "either"),
      "单人交件开关不符",
    );
  }
}

export async function runDraftSetups(host, outsider, { queryAssistant, step }) {
  const studios = new Map();
  for (const example of examples) {
    const timed =
      example === competition
        ? {
            time_pending: false,
            starts_at: new Date(Date.now() + 86_400_000).toISOString(),
            ends_at: new Date(Date.now() + 90_000_000).toISOString(),
          }
        : {};
    studios.set(example, await verifyExample(host, example, timed));
  }
  studios.set(competition, await verifyCopy(host, outsider, studios.get(competition)));
  for (const [example, studio] of studios) {
    const live = await publish(studio, outsider);
    if (example === academic) await verifySchedule(studio, live, outsider, queryAssistant);
  }
  step("六类七模板按默认规则发布，没有介绍和可选配置也能发，选“只限名单”须先导入");
  await closeAndPublish(host, await verifyExample(host, forum));
  step("并发复制同一份草稿，重建板块连接与报名题，关闭缺项后仍能发布");
  await verifyLegacyActivities(host, outsider);
  step("旧客户端学术场仍可直接报名，休闲局保留审批、手动步骤、打卡和抽奖连接");
  await verifyModes(host, outsider);
  step("比赛的个人、组队和两者都行三种方式保留各自板块、连接和步骤");
}

export async function verifyDraftSetups(outsider) {
  const { register, step } = await import("./http.mjs");
  const { queryAssistant } = await import("./assistant.mjs");
  const host = await register("preset-maker", "联调模板主办方");
  await runDraftSetups(host, outsider, { queryAssistant, step });
}
