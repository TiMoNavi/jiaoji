import { isDeepStrictEqual } from "node:util";
import { verify } from "./onsite-client.mjs";
import { send } from "./registration-client.mjs";

export const proof = {
  name: "乔岚",
  contact: "e2e_hall_map",
  senderContact: "e2e_line_map",
  ownerContact: "e2e_owner_note",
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
const personKeys = ["card", "display_name", "id", "kind", "reason", "recommendation_id"];

export function privateData(value) {
  const data = JSON.stringify(value);
  const markers = [
    proof.privateNeed,
    proof.need,
    proof.contact,
    proof.senderContact,
    proof.ownerContact,
    "误差记录",
    "recommendation_only",
  ];
  verify(!markers.some((marker) => data.includes(marker)), "推荐结果混入受限需要或联系方式");
  verify(
    !/"(?:contacts|channels|admission_id|source_version|priority|snapshot|fact_ids|ranking)"\s*:/.test(
      data,
    ),
    "推荐包含联系方式或内部记录",
  );
}

export function checkPersonCard(data, visibleNeeds) {
  const { card, ...rest } = data;
  const keys = ["avatar", "tagline", "identity", "work", "offers", "needs", "interests"];
  verify(
    card &&
      typeof card.tagline === "string" &&
      Object.keys(card).every((key) => keys.includes(key)),
    "卡片内容缺失或混入额外字段",
  );
  for (const section of [card.identity, card.work, card.offers]) {
    verify(
      Array.isArray(section) && section.every((text) => typeof text === "string"),
      "卡片栏目格式不符",
    );
  }
  if (card.interests !== undefined) {
    const title = visibleNeeds.includes(proof.need) ? "观测彗星" : "排球训练";
    verify(isDeepStrictEqual(card.interests, [{ title }]), "兴趣栏目混入未授权的内容");
  }
  verify(isDeepStrictEqual(card.needs, visibleNeeds), "应展示的同场需要与卡片不符");
  // 同场需要的原文只在这个栏目里放行，其他字段仍逐一核对。
  privateData({ ...rest, card: { ...card, needs: [] } });
}

// 这对虚构成员只有两项公开技能。缩短时可以省去“为校园导览”，不能丢掉事实或互换归属。
function reasonFor(person, team) {
  const { reason, kind } = person;
  verify(typeof reason === "string" && reason.length <= 30, "推荐理由缺失或超过 30 字");
  const offer = "TA" + proof.help;
  if (kind === "mutual") {
    const mine = proof.mine.replace(/^为校园导览/u, "");
    verify(reason === offer + "，你" + mine, "互补理由缺少双方允许引用的依据或归属错误");
  } else if (kind === "member") {
    verify(
      reason === "TA 写道「" + proof.help + "」" || reason === "TA 的兴趣栏写着「排球训练」",
      "普通同场成员只能引用本人的可见原话",
    );
  } else {
    verify(!/路线图|帮到对方|你提到|对方也|私密|互补/.test(reason), "私密需要暴露反向理由");
    const expected = team ? offer + "，可聊聊队里怎么分工" : "你想" + proof.need + "，" + offer;
    verify(reason === expected, "单向理由未对应本次公开需要或队伍缺口与本人经历");
  }
  // 只排除这句已校验过的公开需要，不能整体放宽详情、画像和其他字段的私密检查。
  return reason.replace(proof.need, "");
}

export function cardFor(items, helper, kind, team = false) {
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
  verify(person.kind === kind, "推荐关系与双方授权不符");
  const reason = reasonFor(person, team);
  checkPersonCard({ ...person, reason }, kind === "mutual" ? [proof.privateNeed] : []);
  return person;
}

export function checkOffer(detail, text) {
  const fact = detail.page?.facts.find(
    (item) => item.text === text && item.role === "offer" && item.block === "offers",
  );
  verify(
    fact?.id &&
      detail.card.offers.includes(text) &&
      detail.facts.some(
        (row) =>
          row.id === fact.id &&
          row.role === fact.role &&
          row.block === fact.block &&
          row.text === text,
      ),
    "卡片、完整主页与可引用事实中没有同一条公开供给",
  );
}

export function checkDetail(detail, card, team = false) {
  verify(
    detail.brief?.reason === card.reason &&
      detail.brief?.recommendation_id === card.recommendation_id,
    "详情与本次推荐的理由或编号不符",
  );
  const brief = { ...detail.brief, reason: reasonFor(card, team) };
  checkPersonCard({ ...detail, brief }, card.kind === "mutual" ? [proof.privateNeed] : []);
  verify(isDeepStrictEqual(detail.card, card.card), "卡片和详情的可见内容不一致");
  verify(
    detail.brief?.id === card.id && detail.page?.owner?.displayName === proof.name,
    "旧卡混入其他人的主页或没有完整发布页",
  );
  checkOffer(detail, proof.help);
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
  privateData({ ...data, items: data.items.filter((item) => item.kind !== "person") });
  return data.items;
}

export async function shown(room, path = discover(room), kind = "help") {
  const team = path.startsWith(root(room) + "/teams/");
  const card = cardFor(await feed(room, path), room.helper, kind, team);
  checkDetail(await read(room.seeker, detailPath(room, card)), card, team);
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
