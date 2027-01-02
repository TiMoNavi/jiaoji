import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { ProfileFirstStep } from "@jiaoji/schema";
import { InterviewQuestion } from "../components/flow/interview-question";
import { InterviewReview } from "../components/flow/interview-review";
import type { Interview } from "../components/flow/use-interview";

const page: ProfileFirstStep = {
  next: "interview",
  prompt: "核对已有内容",
  draft_version: 1,
  display_name: "叶知秋",
  offer: { id: "f_7Kx2mP9q", text: "给步行地图配色", confirmed: true },
  interest: null,
  state: "draft",
  evidence: [],
  materials: [],
  material_ids: [],
  materials_unavailable: false,
};

function form(status?: "draft" | "confirmed") {
  const offer = {
    id: page.offer!.id,
    block: "offers",
    status: "confirmed",
    text: page.offer!.text,
    audience: "public",
  };
  const cover = {
    id: "f_Af5pAcJe",
    block: "cover",
    status,
    text: "我为社区画地图。",
    audience: "public",
  };
  const facts = status ? [offer, cover] : [offer];
  const interview = {
    account: { display_name: page.display_name },
    step: { saving: false, page, path: ["welcome", "review"] },
    draft: { view: { profile: { facts } } },
    thread: { entries: [] },
    needs: { enabled: false },
    submitting: false,
  } as unknown as Interview;
  const review = renderToStaticMarkup(<InterviewReview interview={interview} />);
  return { interview, review };
}

it("只写了能帮忙的事时，在核对页可选手填介绍或兴趣，逐题填写不启动访谈", () => {
  const { interview, review } = form();
  expect(review).toContain("补一句介绍");
  expect(review).toContain("只写一项兴趣");
  const markup = renderToStaticMarkup(
    <InterviewQuestion interview={interview} question="headline" />,
  );
  expect(markup).toContain("一句话介绍");
  expect(markup).toMatch(/maxLength="160"/i);
  expect(markup).toContain("跳过这题");
  expect(markup).not.toMatch(/required|我感兴趣的事|我能帮忙的事|让小云来访谈/);
});

it.each(["draft", "confirmed"] as const)("已有 %s 介绍时从核对修改，不重复新建", (status) => {
  const { review } = form(status);
  expect(review).not.toContain("补一句介绍");
  expect(review).toContain("先核对一遍内容");
  expect(review).toContain("修改与权限");
  expect(review).toContain(status === "draft" ? "都对，确认 1 项再预览" : "都对，看看效果");
  expect(review).not.toContain("确认并发布");
});
