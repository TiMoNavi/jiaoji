import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { OpeningMessage, openingTopics } from "../src/opening-message";

function profile(work: string[]) {
  return {
    brief: {
      id: "b2374f83-36d9-45ab-a3bf-fef786351253",
      name: "乔木",
      reason: "只有你自己写的需要",
      tags: [],
      tagline: "一句话上的其他信息",
    },
    facts: [],
    card: { work, identity: [], offers: [], needs: ["本场想找同伴"], tagline: "" },
  };
}
it("开场只用获准的经历，去重后推荐三件", () => {
  expect(
    openingTopics(profile(["公园路线图", " 公园路线图 ", "修图", "做步行导航", "蓝晒"])),
  ).toEqual(["公园路线图", "修图", "做步行导航"]);
});
it("需要、社交账号、隐去的联系信息、推荐理由和外部链接不拼成开场", () => {
  const facts = [
    "［邮箱已隐藏］",
    "邮箱 test@example.invalid",
    "https://example.invalid",
    "QQ号 781299",
  ];
  expect(openingTopics(profile(facts))).toEqual([]);
  expect(openingTopics(profile([]))).toEqual([]);
  const { brief, facts: visible } = profile(["公园路线图"]);
  expect(openingTopics({ brief, facts: visible })).toEqual([]);
});
it("长事实按完整字符截短，保留省略号并按屏幕可见文字去重", () => {
  const prefix = "🪐".repeat(63);
  expect(openingTopics(profile([prefix + "合作制图", prefix + "独立创作"]))).toEqual([
    prefix + "…",
  ]);
});
it("打开只给可编辑的草稿，不代发，不在界面露出不可用的话题", () => {
  const onSend = vi.fn();
  const html = renderToStaticMarkup(
    <OpeningMessage
      name="乔木"
      topics={["test@example.invalid", "公园路线图"]}
      busy={false}
      onSend={onSend}
      onCancel={vi.fn()}
    />,
  );
  expect(html).toContain("想和乔木聊什么？");
  expect(html).toContain("你好，看到你写的“公园路线图”，想跟你聊聊。");
  expect(html).not.toContain("test@example.invalid");
  expect(onSend).not.toHaveBeenCalled();
});
it("没有公开话题时不编造经历，空白禁发，重试前能看到原因", () => {
  const html = renderToStaticMarkup(
    <OpeningMessage
      name="乔木"
      topics={[]}
      busy={false}
      error="已经撤回"
      onSend={vi.fn()}
      onCancel={vi.fn()}
    />,
  );
  expect(html).toContain("已经撤回");
  expect(html).not.toContain("看到你写的");
  expect(html).toMatch(/disabled[^>]*>告诉 TA/u);
});

it.each(["我想聊路标", ""])("重新核对后恢复本人的原文，包括用户自己清空的草稿 %s", (value) => {
  const onSend = vi.fn();
  const html = renderToStaticMarkup(
    <OpeningMessage
      name="林禾"
      topics={["纸桥地图"]}
      busy={false}
      draft={{ value, edit: vi.fn() }}
      onSend={onSend}
      onCancel={vi.fn()}
    />,
  );
  expect(html).toContain(">" + value + "</textarea>");
  expect(html).not.toContain("看到你写的");
  expect(onSend).not.toHaveBeenCalled();
});
