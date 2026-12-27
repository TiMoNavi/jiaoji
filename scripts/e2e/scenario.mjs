import { randomUUID } from "node:crypto";
import { mcpKey, ports, tokens } from "./config.mjs";
import { register, step, assert, until, requestUrl } from "./http.mjs";
import { verifyProfileNeeds } from "./profile-needs.mjs";
import { verifyMemberHome } from "./member-home.mjs";
import { verifyDiscovery } from "./discovery.mjs";
import { verifyOnsite } from "./onsite.mjs";
import { verifyInbox } from "./inbox.mjs";
import { verifyDraftSetups } from "./preset-drafts.mjs";
import { verifyPhaseSwitch } from "./phases.mjs";
import { verifyEnrollment } from "./enrollment.mjs";
import { verifyRegistration } from "./registration.mjs";
import { stop } from "./processes.mjs";

const testTitle = "联调活动";

export async function scenario(sqlOf) {
  const alice = await register("alice", "联调甲");
  const bob = await register("bob", "联调乙");
  step("两个账号经网关完成登录和注册");
  const { event, published } = await createEvent(alice, bob);
  await verifyPhaseSwitch(alice, bob, event.data.id);
  await postAndRead(alice, bob, event);
  const activitiesPath = await openTeams(alice, bob, event);
  await submitProject(alice, bob, activitiesPath);
  await claimRoster(alice, bob, event, published);
  await verifyReport(alice, bob, event);
  await verifyProfile(alice, event);
  await exchangeContacts(alice, bob);
  await checkMaterialsAndMatch(alice, bob);
  const chat = await conversation(alice, event);
  await checkAssistant(alice, bob, event, chat);
  await verifyEnrollment(alice, bob);
  await verifyRegistration(alice, bob);
  await verifyDraftSetups(bob);
  await verifyInbox(alice, bob);
  await verifyOnsite(alice, bob);
  await verifyProfileNeeds(alice, bob);
  await verifyMemberHome(alice, bob);
  await verifyDiscovery(alice, bob);
  await verifyErasure(bob, sqlOf);
  return { alice };
}

async function createEvent(alice, bob) {
  const event = await alice.request("/api/events", {
    method: "POST",
    expect: 201,
    body: {
      title: testTitle,
      description: "只在联调库里存在",
      starts_at: new Date(Date.now() + 3600_000).toISOString(),
      ends_at: new Date(Date.now() + 7200_000).toISOString(),
      location: "本机",
      organizer_name: "联调甲",
    },
  });
  const published = await alice.request(`/api/events/${event.data.id}/publish`, {
    method: "POST",
    expect: 200,
  });
  await bob.request(`/api/invites/${published.data.code}/join`, {
    method: "POST",
    expect: 200,
  });
  step("建活动、发布、凭邀请码加入");
  const carol = await register("carol", "联调丙", { invite_code: published.data.code });
  assert(carol.invite && "state" in carol.invite, "注册时的邀请码没有生效", carol.invite);
  step("注册时带邀请码：账号服务请活动模块加人");
  return { event, published };
}

async function postAndRead(alice, bob, event) {
  await alice.request(`/api/events/${event.data.id}/posts`, {
    method: "POST",
    expect: 201,
    body: { body: "广场能发帖" },
  });
  const posts = await bob.request(`/api/events/${event.data.id}/posts`, { expect: 200 });
  assert(posts.data.items?.length === 1, "广场里应该有一条帖子", posts.data);
  step("活动服务：广场发帖、成员可读（名片来自账号服务）");
}

async function openTeams(alice, bob, event) {
  // 板块归 activity 服务：身份和名单经内部接口问活动服务
  const activitiesPath = `/api/events/${event.data.id}/activities`;
  await alice.request(activitiesPath, { method: "POST", body: { kind: "team" }, expect: 201 });
  await bob.request(activitiesPath, { method: "POST", body: { kind: "team" }, expect: 403 });
  await bob.request(activitiesPath, { expect: 200 });
  step("活动板块服务：主办方开组队板块，成员可读");
  return activitiesPath;
}

async function submitProject(alice, bob, activitiesPath) {
  // 项目附件：看板判断权限，位置记在 file 服务自己的表里
  const board = await alice.request(activitiesPath, {
    method: "POST",
    body: { kind: "board" },
    expect: 201,
  });
  const boardPath = `${activitiesPath}/${board.data.id}`;
  const submitted = await bob.request(`${boardPath}/actions`, {
    method: "POST",
    body: {
      action: "submit",
      input: { title: "联调项目", summary: "", url: "" },
      request_id: randomUUID(),
    },
    expect: 200,
  });
  const entry = submitted.data.data.entries[0].id;
  const ticket = await bob.request(`${boardPath}/entries/${entry}/files`, {
    method: "POST",
    body: { name: "说明.pdf", size: 1024 },
    expect: 201,
  });
  assert(ticket.data.url && ticket.data.fields, "没拿到直传凭据", ticket.data);
  const attached = await alice.request(`${boardPath}/files`, { expect: 200 });
  assert(attached.data.files.length === 0, "没传完的附件不该出现", attached.data);
  step("附件服务：经看板拿上传凭据，没传完的不显示");
}

async function importRoster(alice, rosterPath) {
  await alice.request(`${rosterPath}/import`, {
    method: "POST",
    expect: 200,
    body: {
      filename: "名单.csv",
      content: Buffer.from("姓名,学号,单位\n联调乙,E2E001,联调学院").toString("base64"),
      mapping: { 姓名: "name", 学号: "student_id", 单位: "org" },
      methods: ["student_code"],
      informed: true,
    },
  });
}

async function claimRoster(alice, bob, event, published) {
  // 名单：roster 服务经内部接口问账号、活动和画像服务
  const rosterPath = `/api/events/${event.data.id}/roster`;
  await importRoster(alice, rosterPath);
  await bob.request(rosterPath, { expect: 403 });
  const codes = await alice.request(`${rosterPath}/credentials`, {
    method: "POST",
    expect: 200,
    body: { kind: "code" },
  });
  const claimed = await bob.request("/api/roster/claim", {
    method: "POST",
    expect: 200,
    body: {
      invite_code: published.data.code,
      method: "student_code",
      student_id: "E2E001",
      secret: codes.data.items[0].secret,
    },
  });
  assert(claimed.data.state === "claimed", "核验码应该能认领", claimed.data);
  await bob.request(`${rosterPath}/mine`, {
    method: "PUT",
    expect: 204,
    body: claimed.data.prefill,
  });
  const rosterNow = await alice.request(rosterPath, { expect: 200 });
  assert(rosterNow.data.claimed === 1, "名单应该记下认领", rosterNow.data);
  step("名单服务：导入、发核验码、认领、预填资料");
}

async function verifyReport(alice, bob, event) {
  // 统计：core 向各服务要总数
  const reportPath = `/api/reports/events/${event.data.id}`;
  await bob.request(reportPath, { expect: 403 });
  const report = await alice.request(reportPath, { expect: 200 });
  const titles = report.data.sections.map((section) => section.title);
  for (const title of ["报名", "画像", "组队", "项目看板", "连接"]) {
    assert(
      titles.some((item) => item.includes(title.slice(0, 2))),
      `统计里缺 ${title}`,
      titles,
    );
  }
  assert(report.data.tables.includes("报名表"), "应该能导出报名表", report.data);
  step("活动统计：账号、活动、板块、名单、联系方式的总数拼在一起");
}

async function verifyProfile(alice, event) {
  // 画像服务自己的接口经网关到它；进场资料在 core 收下后经内部接口存进画像服务
  const draft = await alice.request("/api/me/profile/draft", { expect: 200 });
  assert(draft.data.profile.owner.displayName === "联调甲", "画像草稿没拿到名片", draft.data);
  await alice.request("/api/me/onboarding", {
    method: "PUT",
    expect: 200,
    body: { name: "联调甲", role: "测试", skills: ["联调"], interests: [], material: "" },
  });
  const stored = await alice.request("/api/me/onboarding", { expect: 200 });
  assert(stored.data.profile?.role === "测试", "进场资料没有存下来", stored.data);
  await alice.request("/api/events/" + event.data.id + "/members", { expect: 200 });
  step("画像服务：草稿、进场资料、主办方看名单");
}

async function exchangeContacts(alice, bob) {
  // core 经内部接口写进联系方式服务
  await bob.request("/api/me/contacts", {
    method: "POST",
    expect: 201,
    body: { kind: "wechat_id", value: "e2e_bob_wx", label: "", audience: "connected" },
  });
  const sent = await alice.request("/api/contacts/requests", {
    method: "POST",
    expect: 201,
    body: { target_id: bob.id, message: "想认识一下" },
  });
  await bob.request(`/api/contacts/requests/${sent.data.id}`, {
    method: "PATCH",
    expect: 200,
    body: { decision: "accepted" },
  });
  const inbox = await alice.request("/api/contacts/inbox", { expect: 200 });
  assert(
    inbox.data.contacts[0]?.channels[0]?.value === "e2e_bob_wx",
    "同意后应该看到对方的联系方式",
    inbox.data,
  );
  step("联系方式服务：添加、发请求、同意、查看（认人和同场来自 core）");

  const bobAccount = await bob.request("/api/account/me", { expect: 200 });
  const path = `/api/profiles/${bobAccount.data.handle}`;
  for (const suffix of ["", "/page"]) {
    const page = await alice.request(path + suffix, { expect: 404 });
    assert(!JSON.stringify(page.data).includes("e2e_bob_wx"), "未发布的主页带出了联系方式");
  }
  step("同意交换后可在收件箱读联系方式，未发布的主页仍然关闭");
}

async function checkMaterialsAndMatch(alice, bob) {
  const materials = await alice.request("/api/materials", { expect: 200 });
  assert(materials.data.items.length === 0, "材料列表应该是空的", materials.data);
  // 访谈视图在 core，资料摘要经内部接口问材料服务
  await alice.request("/api/me/profile/draft", { expect: 200 });
  step("材料服务：经网关列资料（认人来自 core）");

  // 读者也没有发布，先提示自己补完画像，不能从响应推断被查看人有没有发布。
  const person = await alice.request(`/api/match/people/${bob.id}`, { expect: 404 });
  assert(
    person.data.error.code === "not_found" && person.data.error.message.includes("发布我的画像"),
    "未发布的读者不能绕过推荐入口直接取人",
    person.data,
  );
  step("推荐服务：未发布的读者直接取人只得到完善画像提示");
}

async function conversation(alice, event) {
  // 对话归 agent：新对话经它建，core 起草活动的预览经内部接口读它
  const chat = await alice.request(`/api/events/${event.data.id}/conversation`, {
    method: "POST",
    expect: 200,
  });
  await alice.request(`/api/events/by-conversation/${chat.data.id}`, { expect: 200 });
  await verifyTools();
  await alice.request(`/api/conversations/${chat.data.id}`, { method: "DELETE", expect: 204 });
  step("对话服务：建对话、core 经内部接口读、从 core 取 AI 工具、删对话");
  return chat;
}

async function verifyTools() {
  const tools = await requestUrl(`http://127.0.0.1:${ports.agent}/mcp/profile`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${mcpKey}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  const listed = await tools.json();
  assert(
    listed.result?.tools?.some((tool) => tool.name === "profile_propose"),
    "agent 应该从 core 拿到画像工具",
    listed,
  );
  const eventTools = await requestUrl(`http://127.0.0.1:${ports.agent}/mcp/event`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${mcpKey}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
  });
  const eventListed = await eventTools.json();
  assert(
    eventListed.result?.tools?.some((tool) => tool.name === "event_propose"),
    "agent 应该从活动服务拿到办活动工具",
    eventListed,
  );
}

function verifyCapabilities(items) {
  // 虚构活动只开了组队和作品。其他能力有提供方，也必须等本场开板。
  const expected = new Set([
    "event.info",
    "event.organizer",
    "activity.teams",
    "activity.projects",
    "activity.mine",
    "people.activity",
    "people.find",
    "people.view",
    "people.introduce",
  ]);
  const received = items.filter((item) => item.available).map((item) => item.name);
  assert(
    received.length === expected.size && received.every((name) => expected.has(name)),
    "助手应按已开放板块提供能力",
    received,
  );
  for (const name of ["activity.schedule", "activity.contest", "activity.games"]) {
    assert(
      items.find((item) => item.name === name)?.available === false,
      "未开的板块不能交给助手",
      name,
    );
  }
}

async function checkAssistant(alice, bob, event, chat) {
  // 助手：主办方关掉“搜索合适的人”后，同一个调用被助手服务拦下
  const assistantsPath = `/api/assistants/events/${event.data.id}`;
  const before = await alice.request(assistantsPath, { expect: 200 });
  const [people] = before.data.assistants;
  assert(people.version === 0 && people.enabled, "没改过的助手应该是默认配置", before.data);
  verifyCapabilities(before.data.capabilities);
  await bob.request(assistantsPath, { expect: 403 });
  const { preset, audience: _audience, ...settings } = people;
  await alice.request(`${assistantsPath}/${preset}`, {
    method: "PUT",
    body: { ...settings, capabilities: ["event.info"] },
    expect: 200,
  });
  const ask = (name) => askAssistant(bob, chat, preset, name);
  const allowed = await ask("match_event_info");
  assert(
    allowed.denied === null && allowed.output?.value?.title === testTitle,
    "没画像也应能读本场普通信息",
    allowed,
  );
  const refused = await ask("match_browse");
  assert(refused.denied?.includes("搜索合适的人"), "没开放的能力应该被拒绝", refused);
  step("助手：主办方勾选能力，没勾的由助手服务拦下");
}

async function askAssistant(bob, chat, preset, name) {
  const internal = (method, input) =>
    requestUrl(`http://127.0.0.1:${ports.assistant}/internal/assistant/${method}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer agent.${tokens.agent}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
    }).then((response) => response.json());
  const { assistant } = await internal("resolve", { user_id: bob.id, preset, purpose: "activity" });
  return internal("call", {
    ref: assistant.ref,
    purpose: "activity",
    event_id: assistant.event_id,
    owner: { userId: bob.id, eventId: assistant.event_id, conversationId: chat.data.id, turn: 1 },
    namespace: "match",
    name,
    input: {},
  });
}

async function verifyErasure(bob, sqlOf) {
  await bob.request("/api/account/me", { method: "DELETE", expect: 202 });
  await bob.request("/api/account/me", { expect: 401 });
  await until("注销删除清掉联系方式", async () => {
    const [contacts] = await sqlOf("contact")`select
      (select count(*) from contact.contact_channels where user_id = ${bob.id})::int as channels,
      (select count(*) from contact.contact_grants where target_id = ${bob.id}
         or requester_id = ${bob.id})::int as grants`;
    const [events] = await sqlOf("signup")`select
      count(*)::int as members from signup.event_members where user_id = ${bob.id}`;
    const [accounts] = await sqlOf("identity")`select
      count(*)::int as logins from identity.identities where user_id = ${bob.id}`;
    const row = { ...contacts, ...events, ...accounts };
    if (row.channels || row.grants || row.members || row.logins)
      throw new Error(JSON.stringify(row));
    return true;
  });
  step("注销：事件经 Redis 投递，账号、联系方式等服务各删各的");
}
/** 联系方式服务挂掉：主页照常打开，只有联系方式相关的接口报暂时不可用 */
export async function outage(contact, { alice }) {
  stop(contact);
  await until("联系方式服务停下", async () =>
    requestUrl(`http://127.0.0.1:${ports.contact}/api/health`).then(
      () => false,
      () => true,
    ),
  );
  const { data } = await alice.request("/api/account/me", { expect: 200 });
  const page = await alice.request(`/api/profiles/${data.handle}`, { expect: 200 });
  assert(page.data.contacts.length === 0, "服务停了还返回了联系方式", page.data);
  await alice.request("/api/me/contacts", { expect: 503 });
  await alice.request("/api/contacts/inbox", { expect: 502 });
  step("联系方式服务停掉：主页照常，相关接口报暂时不可用");
}
