import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { ProfileFirstStep } from "@jiaoji/schema";
import { InterviewQuick } from "../components/flow/interview-quick";
import type { Interview } from "../components/flow/use-interview";

const page: ProfileFirstStep = {
  next: "interview",
  prompt: "补写快填",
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
  const facts = status ? [{ block: "cover", status, text: "我为社区画地图。" }] : [];
  const interview = {
    step: { saving: false },
    draft: { view: { profile: { facts } } },
  } as Interview;
  return renderToStaticMarkup(<InterviewQuick interview={interview} page={page} />);
}

it("仅写供给可直接手写介绍并去核对，没有兴趣也不需要启用访谈", () => {
  const markup = form();
  expect(markup).toContain("一句话介绍");
  expect(markup).toMatch(/maxLength="160"/i);
  expect(markup).toContain("只保存手填，去核对");
  expect(markup).not.toContain("required");
});

it.each(["draft", "confirmed"] as const)("已有 %s 介绍时引导从核对修改，不重复新建", (status) => {
  const markup = form(status);
  expect(markup).not.toMatch(/maxLength="160"/i);
  expect(markup).toContain("核对");
  expect(markup).toContain("修改");
});
