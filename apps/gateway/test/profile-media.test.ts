import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { routeFor } from "../src/routes";
it("取图和编辑交给画像服务，旧账户路由仍由入口本地处理", () => {
  const id = randomUUID();
  for (const path of [
    "/me/profile/photos",
    `/me/profile/photos/${id}`,
    `/me/profile/media/${id}`,
    `/profiles/lushan/media/${id}`,
  ])
    expect(routeFor("/api" + path)).toBe("profile");
  for (const path of [
    "/me/profile",
    "/profiles/lushan",
    "/avatars/lushan",
    `/profiles/lushan/media/${id}/extra`,
  ])
    expect(routeFor("/api" + path)).toBeUndefined();
});
