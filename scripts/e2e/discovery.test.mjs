import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import test from "node:test";
import { runDiscovery } from "./discovery.mjs";
import { cardFor, checkDetail, detailPath, locked, proof } from "./discovery-checks.mjs";
import { offline } from "./discovery-offline.mjs";

test("虚构成员从需要和队伍找人，保护理由、撤销旧卡、核对联系来源和限额", async () => {
  await offline(async (room) => {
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
    card: { tagline: "导览地图", identity: [], work: [], offers: [proof.help], needs: [] },
    reason: "对方写道「" + proof.help + "」，你可以就这件事向对方请教。",
  };
  return { helper, person, item: { kind: "person", person } };
}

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

test("仅成员可见的需要可以进入当前人的卡片，改为私密后从详情和卡片同时收起", () => {
  const { helper, person, item } = sample();
  const publicInfo = { ...person.card, needs: [proof.privateNeed] };
  const mutual = {
    ...person,
    kind: "mutual",
    reason: person.reason + proof.mine,
    card: publicInfo,
  };
  const detail = {
    brief: { id: person.id },
    card: publicInfo,
    page: { owner: { displayName: proof.name }, facts: [{ text: proof.help }] },
  };
  assert.equal(cardFor([{ ...item, person: mutual }], helper, "mutual"), mutual);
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
  ]) {
    const card = { ...person.card, ...nested };
    assert.throws(() => cardFor([{ ...item, person: { ...person, card } }], helper, "help"));
    assert.throws(() => checkDetail({ ...detail, card }, { ...person, card }));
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
  const detail = {
    brief: { id: person.id },
    card: person.card,
    page: { owner: { displayName: proof.name }, facts: [{ text: proof.help }] },
  };
  checkDetail(detail, person);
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
