import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { send } from "./registration-client.mjs";
import { verify } from "./onsite-client.mjs";
import { absent, discover, proof, respond, shown, teammates } from "./discovery-checks.mjs";

const requests = "/api/contacts/requests";
const inbox = "/api/contacts/inbox";
const exposure = "/api/match/exposure";

function invitation(room, card) {
  return {
    event_id: room.id,
    target_id: room.helper.id,
    request_id: randomUUID(),
    message: "想交流展馆导览的做法",
    ...(card ? { recommendation_id: card.recommendation_id } : {}),
  };
}

export async function rejectOld(room, card) {
  await send(room.seeker, requests, "POST", 403, invitation(room, card));
}

async function preferences(helper, quiet, max_intros_today) {
  const input = { quiet, max_intros_today };
  const next = await send(helper, exposure, "PUT", 200, input);
  verify(isDeepStrictEqual(next, { ...input, time_zone: "UTC" }), "本人免打扰或上限未保存");
  verify(isDeepStrictEqual(await send(helper, exposure), next), "本人重新打开时设置不一致");
}

export async function limits(room) {
  const { helper } = room;
  await send(helper, exposure, "PUT", 422, { quiet: false, max_intros_today: 13 });
  await preferences(helper, true, null);
  await absent(room);
  await absent(room, teammates(room));
  await preferences(helper, false, 0);
  await absent(room);
  await absent(room, teammates(room));
  await preferences(helper, false, null);
  await shown(room, discover(room));
}

async function invite(room, card) {
  const input = invitation(room, card);
  const grant = await send(room.seeker, requests, "POST", 201, input);
  const repeated = await send(room.seeker, requests, "POST", 200, input);
  verify(repeated.already_sent && repeated.id === grant.id, "推荐介绍重试时重复投递");
  const sent = await send(room.seeker, inbox);
  verify(!JSON.stringify(sent).includes(proof.contact), "对方还未同意就能看到联系方式");
  const { outgoing } = sent;
  const own = outgoing.filter((row) => row.id === grant.id);
  verify(
    own.length === 1 &&
      own[0].event_id === room.id &&
      own[0].targetId === card.id &&
      own[0].recommendation_id === card.recommendation_id,
    "本人发出的介绍未关联本场推荐号",
  );
  return grant.id;
}

async function pending(room, expected) {
  const { incoming } = await send(room.helper, inbox);
  const current = incoming.filter((row) => row.status === "pending");
  verify(
    current.length === expected && current.every((row) => row.event_id === room.id),
    "积压数量与本场收件箱不一致",
  );
  verify(
    current.every((row) => !("recommendation_id" in row)),
    "向收件人透露了推荐编号",
  );
  return current;
}

export async function connections(room) {
  await send(room.helper, "/api/me/contacts", "POST", 201, {
    kind: "wechat_id",
    value: proof.contact,
    label: "",
    audience: "connected",
  });
  for (const other of room.writers) await send(other, requests, "POST", 201, invitation(room));
  await pending(room, 4);
  const card = await shown(room, discover(room));
  await respond(room, card, "interested");
  const id = await invite(room, card);
  verify(
    (await pending(room, 5)).some((row) => row.id === id),
    "本人发出的介绍没有到达",
  );
  await absent(room);
  await absent(room, teammates(room));
  await send(room.helper, requests + "/" + id, "PATCH", 200, { decision: "accepted" });
  await pending(room, 4);
  const sent = await send(room.seeker, inbox);
  verify(
    sent.contacts.some((item) => item.channels.some(({ value }) => value === proof.contact)),
    "同意后独立联系入口不可用",
  );
  verify(
    sent.outgoing.some(
      (row) =>
        row.id === id &&
        row.status === "accepted" &&
        row.recommendation_id === card.recommendation_id,
    ),
    "同意后丢失了推荐来源",
  );
  await shown(room, discover(room));
}
