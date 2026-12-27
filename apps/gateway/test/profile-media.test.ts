import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { upstreamFor } from "../src/routes";
it("取图和编辑交给画像服务，旧账户路由仍由 core 处理", () => {
  const paths = { core: "https://core.invalid", services: { profile: "https://profile.invalid" } };
  const id = randomUUID();
  for (const path of [
    "/me/profile/photos",
    `/me/profile/photos/${id}`,
    `/me/profile/media/${id}`,
    `/profiles/lushan/media/${id}`,
  ])
    expect(upstreamFor("/api" + path, paths)).toBe(paths.services.profile);
  for (const path of [
    "/me/profile",
    "/profiles/lushan",
    "/avatars/lushan",
    `/profiles/lushan/media/${id}/extra`,
  ])
    expect(upstreamFor("/api" + path, paths)).toBe(paths.core);
});
