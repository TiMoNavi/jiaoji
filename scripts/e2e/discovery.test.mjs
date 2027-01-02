import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import test from "node:test";
import { runDiscovery } from "./discovery.mjs";
import { cardFor, checkDetail, detailPath, locked, proof } from "./discovery-checks.mjs";
import { offline } from "./discovery-offline.mjs";

test("虚构成员从需要和队伍找人，保护理由、撤销旧卡、核对联系来源和限额", async () => {
  await offline(async (room) => {
    for (const kind of ["application", "application/topics", "stories"]) {
      const path = "/api/conversations/drafts/" + kind;
      const input = { method: "POST", body: {} };
      const login = await room.guest.request(path, input);
      assert.equal(login.status, 401);
      const crossSite = await room.alice.request(path, { ...input, from: "https://other.invalid" });
      assert.equal(crossSite.status, 403);
      assert.equal((await room.alice.request(path, input)).status, 422);
    }
    await runDiscovery(room.alice, room.bob, room);
    assert.deepEqual(
      room.steps.map((step) => step.split(" ")[0]),
      ["U11", "U12", "B26", "B27", "B24", "B29"],
    );
  });
});

test("未发布时两个入口都要能从画像返回推荐，不能只给报错", async () => {
  const error = { code: "forbidden", message: "请先发布画像" };
  const request = async () => ({ status: 403, data: { error } });
  const room = {
    id: randomUUID(),
    board: { id: randomUUID() },
    teamId: randomUUID(),
    seeker: { request },
  };
  await assert.rejects(locked(room));
  error.details = { action: "publish_profile", href: "/chat" };
  await assert.rejects(locked(room));
  error.details.href = "/chat?from=find";
  await locked(room);
});

function sample() {
  const helper = { id: randomUUID() };
  const person = {
    id: helper.id,
    display_name: proof.name,
    recommendation_id: randomUUID(),
    kind: "help",
    card: {
      tagline: "导览地图",
      identity: [],
      work: [],
      offers: [proof.help],
      needs: [],
      interests: [{ title: "排球训练" }],
    },
    reason: "你想校准室内定位，TA在巷口导航调试过室内定位漂移",
  };
  return { helper, person, item: { kind: "person", person } };
}

function detailsFor({ id, recommendation_id, reason, card }) {
  const fact = { id: "offer", role: "offer", block: "offers", text: proof.help };
  return {
    brief: { id, recommendation_id, reason },
    card,
    facts: [fact],
    page: { owner: { displayName: proof.name }, facts: [fact] },
  };
}

test("刷卡与队伍理由按各自入口核对公开依据，拒绝 31 字、未授权事实及反向暗示", () => {
  const { helper, item, person } = sample();
  const read = (reason, team = false) =>
    cardFor([{ ...item, person: { ...person, reason } }], helper, "help", team);
  const team = "TA在巷口导航调试过室内定位漂移，可聊聊队里怎么分工";
  assert.equal(read(team, true).reason, team);
  assert.throws(() => read(team));
  assert.throws(() => read(person.reason, true));
  assert.throws(() => read(person.reason.padEnd(31, "长")), /超过 30 字/);
  for (const reason of [
    "你想校准室内定位，TA在巷口导航主持过定位研发",
    "TA在巷口导航调试过室内定位漂移，也需要路线图",
    "你想校准室内定位，TA提到误差记录",
  ])
    assert.throws(() => read(reason));
});

test("一方设为只用于推荐后，不能暗示双向、混进需要或返回额外字段", () => {
  const { helper, item, person } = sample();
  const read = (data) => cardFor([data], helper, "help");
  assert.equal(read(item), person);
  for (const tail of [proof.privateNeed, proof.mine, "这也能帮到对方。"]) {
    assert.throws(() => read({ ...item, person: { ...person, reason: person.reason + tail } }));
  }
  assert.throws(() => read({ ...item, person: { ...person, fact_ids: [] } }));
  assert.throws(() => read({ ...item, admission_id: "hidden" }));
  assert.throws(() => cardFor([item, item], helper, "help"));
  assert.throws(() => cardFor([item], helper, "mutual"));
});

test("没有共同用词也保留同场成员，只能引用可见事实，不能虚构互补或透露私密需要", () => {
  const { helper, item, person } = sample();
  const card = { ...person, kind: "member", reason: "TA 写道「" + proof.help + "」" };
  const read = (reason) => cardFor([{ ...item, person: { ...card, reason } }], helper, "member");
  assert.deepEqual(read(card.reason), card);
  checkDetail(detailsFor(card), card);
  assert.throws(() => read(person.reason));
  assert.throws(() => read("TA 写道「" + proof.privateNeed + "」"));
  assert.throws(() => read("TA 擅长木工，可以帮你完成雕刻"));
});

test("仅成员可见的需要可以进入当前人的卡片，改为私密后从详情和卡片同时收起", () => {
  const { helper, person, item } = sample();
  const publicInfo = { ...person.card, needs: [proof.privateNeed] };
  const mutual = {
    ...person,
    kind: "mutual",
    reason: "TA在巷口导航调试过室内定位漂移，你绘制过分层路线图",
    card: publicInfo,
  };
  const detail = detailsFor(mutual);
  assert.equal(cardFor([{ ...item, person: mutual }], helper, "mutual"), mutual);
  assert.throws(() =>
    cardFor([{ ...item, person: { ...mutual, reason: person.reason } }], helper, "mutual"),
  );
  checkDetail(detail, mutual);
  assert.throws(() =>
    checkDetail({ ...detail, page: { ...detail.page, needs: [proof.privateNeed] } }, mutual),
  );
  assert.throws(() => checkDetail(detail, person));
  assert.throws(() =>
    cardFor([{ ...item, person: { ...person, card: publicInfo } }], helper, "help"),
  );
  for (const nested of [
    { handle: "social" },
    { offers: [proof.contact] },
    { work: [proof.senderContact] },
    { identity: [proof.ownerContact] },
    { tagline: proof.privateNeed },
    { tagline: proof.need },
    { interests: [{ title: "排球训练", detail: proof.privateNeed }] },
  ]) {
    const card = { ...person.card, ...nested };
    assert.throws(() => cardFor([{ ...item, person: { ...person, card } }], helper, "help"));
    assert.throws(() => checkDetail(detailsFor({ ...person, card }), { ...person, card }));
  }
});

test("详情绑定本场、此人和本次推荐，不能只给简卡或携带联系方式", () => {
  const { person } = sample();
  const room = { id: randomUUID() };
  const expected =
    "/api/match/people/" +
    person.id +
    "?event_id=" +
    room.id +
    "&recommendation_id=" +
    person.recommendation_id;
  assert.equal(detailPath(room, person), expected);
  const detail = detailsFor(person);
  checkDetail(detail, person);
  assert.throws(() => checkDetail({ ...detail, facts: [] }, person));
  assert.throws(() =>
    checkDetail({ ...detail, facts: [{ ...detail.facts[0], block: "interests" }] }, person),
  );
  assert.throws(() =>
    checkDetail({ ...detail, facts: [{ ...detail.facts[0], id: "other" }] }, person),
  );
  assert.throws(() =>
    checkDetail({ ...detail, brief: { ...detail.brief, reason: proof.privateNeed } }, person),
  );
  assert.throws(() =>
    checkDetail({ ...detail, brief: { ...detail.brief, recommendation_id: randomUUID() } }, person),
  );
  assert.throws(() => checkDetail({ brief: detail.brief }, person));
  assert.throws(() => checkDetail({ ...detail, contacts: ["private"] }, person));
  assert.throws(() => checkDetail({ ...detail, needs: [proof.privateNeed] }, person));
});

test("注册失败不能带出账号信息", async () => {
  const register = async () => {
    throw new Error("private-marker");
  };
  await assert.rejects(runDiscovery({}, {}, { register }), { message: "推荐虚构账号未通过" });
});
