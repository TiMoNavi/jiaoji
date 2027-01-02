import { expect, it } from "vitest";
import { scenes } from "../components/presentation-input";
import { people } from "../components/sections/recommendation/demo";
import { sources } from "../components/sections/profile/sources";

it("官网导航围绕线下活动、AI 画像、AI 推荐", () => {
  expect(scenes[0].hint).toContain("线下活动");
  expect(scenes.find(({ id }) => id === "profile")?.title).toContain("画像");
  expect(scenes.find(({ id }) => id === "recommendations")?.title).toContain("推荐");
});
it("个人主页示例不携带本场需要，推荐使用已有默认头像", () => {
  for (const source of sources) {
    expect(source).not.toHaveProperty("preference");
    expect(source).toHaveProperty("collaboration");
  }
  expect(people.length).toBeGreaterThan(0);
  for (const person of people) expect(person.image).toBe("/avatars/default-circle.png");
});
