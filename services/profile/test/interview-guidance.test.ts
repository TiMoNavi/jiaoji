import { readFileSync } from "node:fs";
import { it, expect } from "vitest";

const guidance = (name: string) =>
  readFileSync(new URL("../../../skills/jiaoji-profile-builder/" + name, import.meta.url), "utf8");

it("访谈先邀请交资料，允许跳过、手填和续问，联系渠道可选，活动需要不写进主页", () => {
  const skill = guidance("SKILL.md");
  expect(skill).toContain("first_step");
  expect(skill).toContain("一分钟快填");
  expect(skill).toMatch(/先.{0,12}简历.{0,8}作品.{0,8}链接/u);
  expect(skill).toContain("可以跳过");
  expect(skill).toContain("每轮都核对最新选择");
  expect(skill).toContain("未选、已撤销或读取失败的材料都不能沿用旧结果");
  expect(skill).toContain("先提交并勾选");
  expect(skill).toContain("联系方式完全自愿");
  expect(skill).toContain("本场需要不写进主页");
  expect(skill).not.toMatch(/帮他填写联系方式|帮他记着|自动放出.*联系方式|联系方式.{0,4}必须填写/u);
  for (const name of [
    "SKILL.md",
    "references/blocks.md",
    "references/lenses/hackathon.md",
    "examples/propose.md",
  ]) {
    expect(guidance(name)).not.toMatch(/`seeking(?:\.detail)?`|"block":\s*"seeking"/u);
  }
});
