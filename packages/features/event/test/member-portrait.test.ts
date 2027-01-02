import { expect, it } from "vitest";
import type { ProfileData } from "@jiaoji/schema";
import { memberPhoto, restorePortrait } from "../src/member-portrait";

const fallback = "/avatars/default-circle.png";
const handle = "cloud-notes";
const mediaId = "39030c13-6f1d-445b-9833-462858123d90";
const photo = "/api/profiles/" + handle + "/media/" + mediaId;
const event = "?event_id=4890fa4f-b3ee-4ed5-bffe-ccb1d4f642d2";
const account = "/api/avatars/" + handle + "?v=1864027859000";

function page(src?: string, view: ProfileData["meta"]["view"] = "anyone", id?: string) {
  const avatar = src ? { src, mediaId: id, alt: "本人头像" } : undefined;
  return { owner: { handle, displayName: "小云", avatar }, meta: { publishedNo: 2, view } };
}

it("名单没有头像授权，单靠主页地址或名字不能猜头像", () => {
  expect(memberPhoto()).toBe(fallback);
  expect(memberPhoto(handle)).toBe(fallback);
  expect(memberPhoto(handle, page())).toBe(fallback);
  expect(memberPhoto("other-guest", page(account))).toBe(fallback);
  expect(memberPhoto(handle, { ...page(account), meta: { view: "anyone" } })).toBe(fallback);
});

it("原样使用该成员已发布并对当前访客开放的照片，不去掉场次约束", () => {
  expect(memberPhoto(handle, page(account))).toBe(account);
  expect(memberPhoto(handle, page(photo, "anyone", mediaId))).toBe(photo);
  for (const view of ["event", "connected"] as const)
    expect(memberPhoto(handle, page(photo + event, view, mediaId))).toBe(photo + event);
  const own = "/api/me/profile/media/" + mediaId;
  expect(memberPhoto(handle, page(own, "owner", mediaId))).toBe(own);
  expect(memberPhoto(handle, page(own, "anyone", mediaId))).toBe(fallback);
});

it("不拿其他人的地址、另一张照片、无权的场次或外部地址当头像", () => {
  for (const src of [
    photo.replace(handle, "other-guest"),
    account.replace(handle, "other-guest"),
    "https://image.invalid/user.png",
    photo + event,
  ])
    expect(memberPhoto(handle, page(src, "anyone", mediaId))).toBe(fallback);
  expect(memberPhoto(handle, page(photo, "anyone", "98dbefe7-a600-4958-a6a6-b5ebbd64fa19"))).toBe(
    fallback,
  );
  expect(memberPhoto(handle, page(photo, "event", mediaId))).toBe(fallback);
  expect(memberPhoto(handle, page(photo + event + "&debug=1", "event", mediaId))).toBe(fallback);
});

it("图片失效后只回退一次，避免默认图也失败时循环", () => {
  const calls: string[] = [];
  const image = {
    getAttribute: () => calls.at(-1) ?? photo,
    set src(value: string) {
      calls.push(value);
    },
  };
  restorePortrait(image);
  restorePortrait(image);
  expect(calls).toEqual([fallback]);
});
