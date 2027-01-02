import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { send } from "./registration-client.mjs";
import { verify } from "./onsite-client.mjs";

const ordinaryText = "只在纸舟工坊找蓝色折纸";
const stoppedText = "只在纸舟工坊借橙色尺子";
const privateText = "只在纸舟论坛找插画印刷建议";
const editedText = "只在纸舟论坛交流印刷经验";
const markers = [ordinaryText, stoppedText, privateText, editedText];

export function noNeeds(...views) {
  const encoded = JSON.stringify(views);
  verify(!markers.some((text) => encoded.includes(text)), "本场需要混入画像、分享或推荐内容");
}

function urls(event, author) {
  const path = "/api/match/events/" + event.id + "/needs";
  return { path, member: path + "/members/" + author.id };
}

async function own(actor, path, visibility, expected = []) {
  const result = await send(actor, path);
  verify(
    result?.writable === true && result.default_visibility === visibility,
    "本场需要的默认范围或可写状态不符",
  );
  const actual = result.items;
  verify(
    actual?.length === expected.length &&
      expected.every((item) => actual.some((row) => isDeepStrictEqual(row, item))),
    "本人需要丢失、重复或混入其他活动",
  );
}

async function member(actor, path, expected = []) {
  const result = await send(actor, path);
  const items = expected.map(({ id, version, text, category }) => ({
    id,
    version,
    text,
    category,
  }));
  verify(isDeepStrictEqual(result, { items }), "同场成员看到了不该出现的需要或额外字段");
}

async function add(actor, path, text, visibility) {
  const input = { request_id: randomUUID(), text };
  const result = await send(actor, path, "POST", 200, input);
  verify(
    result.id &&
      result.text === text &&
      result.version === 1 &&
      result.visibility === visibility &&
      result.status === "active",
    "新增需要的文本、状态或默认范围不符",
  );
  verify(
    isDeepStrictEqual(await send(actor, path, "POST", 200, input), result),
    "重复保存生成了第二条需要",
  );
  return result;
}

async function revise(actor, path, item, patch) {
  const target = path + "/" + item.id;
  const input = { version: item.version, ...patch };
  const changed = await send(actor, target, "PATCH", 200, input);
  verify(
    isDeepStrictEqual(changed, { ...item, ...patch, version: item.version + 1 }),
    "修改需要后版本或可见范围不符",
  );
  await send(actor, target, "PATCH", 409, input);
  return changed;
}

async function stop(actor, path, item) {
  const target = path + "/" + item.id;
  const body = { version: item.version };
  const stopped = await send(actor, target + "/stop", "POST", 200, body);
  verify(
    isDeepStrictEqual(stopped, { ...item, status: "stopped", version: item.version + 1 }),
    "停止需要没有生效",
  );
  verify(
    isDeepStrictEqual(await send(actor, target + "/stop", "POST", 200, body), stopped),
    "重试停止需要改变了版本",
  );
  await send(actor, target, "PATCH", 409, { version: stopped.version, visibility: "members" });
  return stopped;
}

export async function ordinaryNeeds({ author, reader, outsider }, event) {
  const { path, member: view } = urls(event, author);
  await own(author, path, "members");
  await send(outsider, view, "GET", 403);
  const original = await add(author, path, ordinaryText, "members");
  await member(reader, view, [original]);
  const hidden = await revise(author, path, original, { visibility: "recommendation_only" });
  await member(reader, view);
  const second = await add(author, path, stoppedText, "members");
  await member(reader, view, [second]);
  await send(reader, path + "/" + hidden.id, "PATCH", 404, {
    version: hidden.version,
    visibility: "members",
  });
  const stopped = await stop(author, path, second);
  await member(reader, view);
  await own(author, path, "members", [hidden, stopped]);
  return { path, view, hidden, stopped };
}

export async function forumNeeds({ author, reader, outsider }, event, previous) {
  const { path, member: view } = urls(event, author);
  await own(author, path, "recommendation_only");
  await send(outsider, view, "GET", 403);
  await member(reader, view);
  await send(author, path + "/" + previous.hidden.id, "PATCH", 404, {
    version: previous.hidden.version,
    visibility: "members",
  });
  const original = await add(author, path, privateText, "recommendation_only");
  await member(reader, view);
  const shared = await revise(author, path, original, { visibility: "members", text: editedText });
  await member(reader, view, [shared]);
  await member(reader, previous.view);
  await own(author, previous.path, "members", [previous.hidden, previous.stopped]);
  await send(author, previous.path + "/" + shared.id + "/stop", "POST", 404, {
    version: shared.version,
  });
  const stopped = await stop(author, path, shared);
  await member(reader, view);
  const active = await add(author, path, privateText, "recommendation_only");
  await own(author, path, "recommendation_only", [stopped, active]);
  await member(reader, view);
}
