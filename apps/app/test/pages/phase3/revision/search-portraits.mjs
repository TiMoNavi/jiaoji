import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { eventId } from "../../fixtures.mjs";

// 仅虚构账号的已发布头像。调用方仍须通过推荐号、同场范围和撤权检查。
const portraits = new Map([
  ["乔木", "qiaomu"],
  ["乔然", "qiaoran"],
  ["陆寻", "luxun"],
  ["游栩", "youxu"],
  ["陈柠", "chenning"],
]);

export function samplePhoto(page) {
  const { handle, displayName, avatar } = page.owner;
  const expected = portraits.get(displayName);
  assert(expected && handle === expected);
  assert(page.scope === "global" || page.scope === "event:" + eventId);
  assert(
    page.meta.view === "event" && page.meta.publishedNo > 0 && page.meta.draftVersion === undefined,
  );
  if (!avatar) return;
  const src = "/api/avatars/" + handle + "?v=1";
  assert(
    avatar.src === src && !avatar.mediaId && ["", displayName + "的头像"].includes(avatar.alt),
  );
  return { src, alt: "" };
}

export async function photoResponse(state, { url, method, role }) {
  assert(role === "member" && method === "GET");
  const key = url.pathname + url.search;
  const issued = [...state.shown].map(
    (id) => state.planet.issued.get(id)?.detail ?? state.data.details.get(id),
  );
  const detail = issued.find((item) => item && samplePhoto(item.page)?.src === key);
  assert(detail && !detail.contacts, "只能读取已签发的虚构成员头像");
  assert(!state.planet.withdrawn.has(detail.brief.id), "已撤权成员的头像不应被请求");
  const file = new URL("../../../../public/avatars/default-rect.png", import.meta.url);
  return {
    body: await readFile(file),
    contentType: "image/png",
    headers: { "cache-control": "private, no-store" },
  };
}
