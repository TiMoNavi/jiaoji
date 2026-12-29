import { isDeepStrictEqual } from "node:util";
import { verify } from "./onsite-client.mjs";
import { send } from "./registration-client.mjs";

export function contactPath(owner, inEvent, code) {
  const base = inEvent ? "/api/profiles/by-id/" + owner.id : owner.home;
  const params = new URLSearchParams();
  if (inEvent) params.set("event_id", owner.eventId);
  if (code) params.set("ticket", code.ticket);
  const picture = code ? "/images/" + code.kind : "";
  return base + "/contacts" + picture + (params.size ? "?" + params : "");
}

function noStore(headers) {
  const directives = headers
    .get("cache-control")
    ?.toLowerCase()
    .split(/\s*,\s*/u);
  verify(directives?.includes("no-store"), "网关没有禁止缓存联系栏或图片");
}

function privateValues(owner) {
  return [
    owner.shared.label,
    owner.shared.value,
    owner.secret.label,
    owner.secret.value,
    ...owner.codes.map((row) => row.bytes.toString("base64")),
  ];
}

export function noPrivateData(owner, ...views) {
  const data = JSON.stringify(views);
  const privateMarkers = [
    ...privateValues(owner),
    "data:image/",
    "/contacts/images/",
    "/me/contact-qrs/",
    "ticket=",
    '"ticket":',
  ];
  verify(!privateMarkers.some((text) => data.includes(text)), "不应返回文字、备注、图片或地址");
}

export async function maskedProfile(viewer, owner, member = false) {
  const summary = await send(viewer, owner.home);
  const page = await send(viewer, owner.home + "/page");
  verify(isDeepStrictEqual(summary.contacts, []), "旧版摘要中出现了未获授权的联系方式");
  noPrivateData(owner, page, summary);
  if (!member) return;
  const search = "?event_id=" + owner.eventId;
  const eventPage = await send(viewer, owner.home + "/page" + search);
  const detail = await send(viewer, "/api/match/people/" + owner.id + search);
  noPrivateData(owner, eventPage, detail);
}

function expectedState(viewer, owner, state, grantId, supplemented) {
  const data = { state, pub_no: owner.pubNo };
  if (state === "guest") return data;
  data.viewer_id = viewer.id;
  if (state === "different") return data;
  data.peer_id = owner.id;
  if (state !== "self") data.event_id = owner.eventId;
  if (grantId) data.grant_id = grantId;
  if (state === "outgoing" || state === "incoming") data.supplemented = supplemented;
  return data;
}

function expectedItems(owner, state, items) {
  const self = state === "self";
  const friend = state === "friend";
  const sameEvent = !["guest", "different"].includes(state);
  const expected = [self || friend ? owner.shared : { kind: owner.shared.kind }];
  if (self) expected.push(owner.secret);
  for (const { kind, audience } of owner.codes) {
    if (!self && audience === "owner") continue;
    if (!self && !friend && !(audience === "event" && sameEvent)) {
      expected.push({ kind });
      continue;
    }
    const ticket = items.find((item) => item.kind === kind)?.ticket;
    verify(typeof ticket === "string" && /^[\w.-]{16,512}$/u.test(ticket), "缺少有效取图凭据");
    expected.push({ kind, ticket });
  }
  return expected;
}

function checkPanel(viewer, owner, panel, { state, grantId, supplemented = false }) {
  const { items, ...fields } = panel;
  const expected = expectedState(viewer, owner, state, grantId, supplemented);
  verify(isDeepStrictEqual(fields, expected), "联系栏身份、申请状态或发布版不符");
  const byKind = (a, b) => a.kind.localeCompare(b.kind);
  const visible = expectedItems(owner, state, items);
  verify(
    isDeepStrictEqual(items.toSorted(byKind), visible.sort(byKind)),
    "联系栏泄露受限字段、漏掉获准项目或混入其他人的内容",
  );
}

async function readImage(viewer, owner, inEvent, item) {
  const path = contactPath(owner, inEvent, item);
  verify(
    !privateValues(owner).some((value) => decodeURIComponent(path).includes(value)),
    "图片地址含有私人值",
  );
  const { status, data, headers } = await viewer.request(path);
  noStore(headers);
  const picture = owner.codes.find((code) => code.kind === item.kind);
  verify(
    status === 200 &&
      headers.get("content-type") === "image/png" &&
      Buffer.isBuffer(data) &&
      data.equals(picture.bytes),
    "获准的图片没有经网关按原始字节返回",
  );
  return { viewer, owner, path, inEvent, item };
}

export async function readContacts(viewer, owner, expected) {
  const pages = ["guest", "different", "self"].includes(expected.state) ? [false] : [false, true];
  const pictures = [];
  for (const inEvent of pages) {
    const response = await viewer.request(contactPath(owner, inEvent));
    verify(response.status === 200, "联系栏读取失败，收到 " + response.status);
    noStore(response.headers);
    checkPanel(viewer, owner, response.data, expected);
    for (const item of response.data.items) {
      if (item.ticket) pictures.push(await readImage(viewer, owner, inEvent, item));
    }
  }
  return pictures;
}

export async function deniedImage({ viewer, owner, path }, expected = 404) {
  const { data, status, headers } = await viewer.request(path);
  noStore(headers);
  verify(
    status === expected &&
      !headers.get("content-type")?.startsWith("image/") &&
      data.error?.code === (expected === 401 ? "unauthorized" : "not_found"),
    "未获授权或已失效的地址仍可取图，或接口未按约定拒绝读取",
  );
  noPrivateData(owner, data);
}

export async function deniedPictures(pictures) {
  verify(pictures.length, "没有取得供重新核对的旧图片地址");
  for (const picture of pictures) await deniedImage(picture);
}

export async function checkBinding(picture, guest, observer) {
  const { owner, item, inEvent } = picture;
  await deniedImage({ ...picture, viewer: guest }, 401);
  await deniedImage({ ...picture, viewer: observer });
  await deniedImage({ ...picture, path: contactPath(owner, !inEvent, item) });
  const other = owner.codes.find((code) => code.kind !== item.kind);
  const wrongKind = { ...item, kind: other.kind };
  await deniedImage({ ...picture, path: contactPath(owner, inEvent, wrongKind) });
}
