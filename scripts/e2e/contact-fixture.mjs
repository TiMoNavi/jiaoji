import { isDeepStrictEqual } from "node:util";
import { crc32, deflateSync } from "node:zlib";
import { verify } from "./onsite-client.mjs";
import { first, confirm, publishPage, root } from "./profile-needs-steps.mjs";
import { draft, join, publish, send } from "./registration-client.mjs";

const pictures = "/api/me/contact-qrs";

// 每人每项用不同颜色的单像素 PNG。即使取到另一张有效图片，字节对照也会失败。
function chunk(name, data) {
  const bytes = Buffer.alloc(12 + data.length);
  bytes.writeUInt32BE(data.length);
  bytes.write(name, 4);
  data.copy(bytes, 8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
  return bytes;
}

export function sampleImage(color) {
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", Buffer.from("00000001000000010802000000", "hex")),
    chunk("IDAT", deflateSync(Buffer.from([0, color, 126, 188]))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function picturePath(owner, item) {
  return pictures + "/" + item.kind + "?expected_user_id=" + owner.id;
}

async function upload(owner, item) {
  const path = item.legacy
    ? pictures + "/" + item.kind
    : picturePath(owner, item) + "&audience=" + item.audience;
  const receipt = await send(owner, path, "PUT", 200, item.bytes);
  verify(receipt.uploaded && receipt.kind === item.kind, "没有保存指定种类的示意图");
}

async function settings(owner) {
  const status = await send(owner, pictures);
  const current = await send(owner, pictures + "/settings");
  verify(
    current.user_id === owner.id && current.items.length === owner.codes.length,
    "本人的图片设置数量或归属不符",
  );
  const expected = Object.fromEntries(
    owner.kinds.map((kind) => [kind, owner.codes.some((code) => code.kind === kind)]),
  );
  verify(isDeepStrictEqual(status, expected), "旧版图片状态与保存的种类不符");
  for (const { kind, audience, legacy } of owner.codes) {
    const row = current.items.find((item) => item.kind === kind);
    verify(
      row?.revision && row.audience === audience && row.legacy === legacy,
      "旧图标记、受众或版本不符",
    );
  }
  return current.items;
}

export async function changeAudience(owner, item, audience, other) {
  const before = await settings(owner);
  const { revision } = before.find((row) => row.kind === item.kind);
  const body = { expected_user_id: owner.id, revision, audience };
  const path = pictures + "/" + item.kind;
  await send(other, path, "PATCH", 403, body);
  const result = await send(owner, path, "PATCH", 200, body);
  await send(owner, path, "PATCH", 409, body);
  Object.assign(item, { legacy: false, audience });
  const after = await settings(owner);
  const rest = (rows) => rows.filter((row) => row.kind !== item.kind);
  verify(
    isDeepStrictEqual(result.items, after) && isDeepStrictEqual(rest(before), rest(after)),
    "修改一项时其他图片设置变化，或旧回执仍能覆盖新设置",
  );
}

export async function removePicture(owner, item) {
  await send(owner, picturePath(owner, item), "DELETE", 204);
  owner.codes = owner.codes.filter((code) => code !== item);
  await settings(owner);
}

async function publishProfile(owner, interest) {
  const { draft_version } = await send(owner, first);
  const saved = await send(owner, first, "PUT", 200, {
    draft_version,
    material_ids: [],
    offer: { text: "能教人折纸灯笼", category: "skill" },
    interest,
  });
  const pending = [saved.interest, saved.offer].filter((row) => !row.confirmed);
  const confirmed = await confirm(owner, pending);
  const { result } = await publishPage(owner, confirmed, true);
  owner.pubNo = result.pub_no;
}

export async function republish(owner, checkClosed) {
  const previous = owner.pubNo;
  await send(owner, root, "DELETE");
  await checkClosed();
  await publishProfile(owner, "周末收集彩纸图案");
  verify(owner.pubNo > previous, "重新发布后没有取得新的发布版");
}

async function participant(room, actor, name, color, legacy) {
  await join(room, actor, "active");
  const { handle } = await send(actor, "/api/me");
  verify(handle, "新账号缺少个人主页入口");
  const status = await send(actor, pictures);
  const kinds = Object.keys(status);
  verify(
    status.wechat === false && status.social === false && kinds.every((kind) => !status[kind]),
    "新账号已有图片或原有两种状态缺失",
  );
  const codes = kinds.map((kind, index) => ({
    kind,
    bytes: sampleImage(color + index),
    legacy: kind === legacy,
    audience: kind === legacy ? "owner" : "connected",
  }));
  const shared = { kind: "wechat_id", label: "纸灯联络" + name, value: "e2e_lamp_" + color };
  const secret = { kind: "email", label: "私信" + name, value: color + "@paper.invalid" };
  const home = "/api/profiles/" + handle;
  const owner = { ...actor, home, kinds, codes, shared, secret, eventId: room.id };
  await publishProfile(owner, "周末折纸灯" + name);
  await send(owner, "/api/me/contacts", "POST", 201, { ...shared, audience: "connected" });
  await send(owner, "/api/me/contacts", "POST", 201, { ...secret, audience: "owner" });
  for (const item of codes) await upload(owner, item);
  await settings(owner);
  return owner;
}

export async function contactRoom(register) {
  const host = await register("lantern-host", "纸灯主办");
  const room = await publish(await draft(host, "纸灯交流", "open"));
  const sender = await participant(room, await register("lantern-sender", "纸灯小桔"), "桔", 12);
  const recipient = await participant(
    room,
    await register("lantern-recipient", "纸灯小荷"),
    "荷",
    124,
    "social",
  );
  verify(isDeepStrictEqual(sender.kinds, recipient.kinds), "两个账号取得的图片种类不一致");
  const observer = await register("lantern-observer", "纸灯小蓝");
  return { ...room, sender, recipient, observer };
}
