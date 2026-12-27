import { isDeepStrictEqual } from "node:util";
import { verify } from "./onsite-client.mjs";
import { send } from "./registration-client.mjs";

export const proof = {
  name: "乔岚",
  contact: "e2e_hall_map",
  mine: "为校园导览绘制过分层路线图",
  help: "在巷口导航调试过室内定位漂移",
  need: "校准室内定位",
  privateNeed: "把误差记录画成路线图",
};

export const root = (room) => "/api/match/events/" + room.id;
export const discover = (room) => root(room) + "/discover";
export const teammates = (room) =>
  root(room) + "/teams/" + room.board.id + "/" + room.teamId + "/people";
export const detailPath = (room, card) =>
  "/api/match/people/" +
  card.id +
  "?event_id=" +
  room.id +
  "&recommendation_id=" +
  card.recommendation_id;
const personKeys = ["display_name", "id", "kind", "reason", "recommendation_id"];

function privateData(value) {
  const data = JSON.stringify(value);
  const markers = [proof.privateNeed, proof.need, proof.contact, "误差记录", "recommendation_only"];
  verify(!markers.some((marker) => data.includes(marker)), "推荐结果混入需要原文");
  verify(
    !/"(?:contacts|channels|admission_id|source_version|priority|snapshot|fact_ids|ranking)"\s*:/.test(
      data,
    ),
    "推荐包含联系方式或内部记录",
  );
}

export function cardFor(items, helper, kind) {
  const people = items.filter((row) => row.kind === "person");
  verify(people.length === 1, "人物卡缺失、重复或混入不合格成员");
  const [item] = people;
  const { person } = item;
  verify(
    Object.keys(item).length === 2 && isDeepStrictEqual(Object.keys(person).sort(), personKeys),
    "人物卡字段越界",
  );
  verify(
    person.id === helper.id && person.display_name === proof.name && person.recommendation_id,
    "没找到本次推荐的人",
  );
  verify(person.kind === kind && person.reason.includes(proof.help), "推荐没有引用有效依据");
  if (kind === "mutual") {
    verify(person.reason.includes(proof.mine), "双方都有公开依据却只说了一边");
  } else {
    verify(!/路线图|帮到对方|你提到|对方也|私密|互补/.test(person.reason), "私密需要暴露反向理由");
  }
  privateData(person);
  return person;
}

export function checkDetail(detail, card) {
  privateData(detail);
  verify(
    detail.brief?.id === card.id && detail.page?.owner?.displayName === proof.name,
    "旧卡混入其他人的主页或没有完整发布页",
  );
  verify(
    detail.page.facts.some((fact) => fact.text === proof.help),
    "完整主页缺少推荐所依据的事实",
  );
}

async function read(actor, path) {
  const result = await actor.request(path, { method: "GET" });
  const purpose = path.startsWith("/api/match/people/") ? "人物详情" : "推荐卡片";
  const status = Number.isInteger(result?.status) ? result.status : "无状态";
  verify(status === 200, purpose + "应返回 200，收到 " + status);
  verify(/\bno-store\b/.test(result.headers.get("cache-control")), "推荐结果可能被缓存");
  return result.data;
}

export async function feed(room, path = discover(room)) {
  const data = await read(room.seeker, path);
  verify(data.event_id === room.id && !data.ended && !data.paused, "未取得本场实时推荐");
  verify(
    data.phase_id === room.phase.current_phase && data.phase_version === room.phase.revision,
    "找人没有使用最新时段",
  );
  verify(data.items.length <= 10, "推荐数量超过一批上限");
  privateData(data);
  return data.items;
}

export async function shown(room, path, kind = "help") {
  const card = cardFor(await feed(room, path), room.helper, kind);
  checkDetail(await read(room.seeker, detailPath(room, card)), card);
  return card;
}

export async function absent(room, path = discover(room)) {
  const items = await feed(room, path);
  verify(!items.some((item) => item.kind === "person"), "受限时仍出现人物卡");
}

export async function locked(room) {
  for (const path of [discover(room), teammates(room)]) {
    const data = await send(room.seeker, path, "GET", 403);
    verify(
      data.error?.code === "forbidden" && data.error?.message.includes("画像") && !data.items,
      "未发布时没有完整锁住找人入口",
    );
    const { details } = data.error;
    verify(
      details?.action === "publish_profile" && details?.href === "/chat?from=find",
      "缺少发布画像后返回推荐的入口",
    );
    privateData(data);
  }
}

export async function respond(room, card, reaction, status = 200) {
  const path = root(room) + "/recommendations/" + card.recommendation_id + "/reaction";
  const data = await send(room.seeker, path, "POST", status, { reaction });
  if (status === 200) verify(isDeepStrictEqual(data, { reaction }), "本次反应未被接受");
}

export async function stale(room, card) {
  const error = await send(room.seeker, detailPath(room, card), "GET", 404);
  verify(error.error?.code === "not_found" && !error.page && !error.brief, "旧卡仍给出主页详情");
  privateData(error);
  await respond(room, card, "interested", 409);
}
