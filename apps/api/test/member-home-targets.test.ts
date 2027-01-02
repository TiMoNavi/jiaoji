import { MemberHome, type PhaseGuide } from "@jiaoji/schema";
import { expect, it } from "vitest";
import { field, read, scene, visit } from "./member-home-samples";

function articles() {
  const { event, activity, sources } = scene("custom");
  const route = field("article", "upcoming");
  const notice = field("article");
  const guide: PhaseGuide = {
    headline: "了解现场安排",
    button: { target: "article", label: "查看图文" },
    steps: [
      { target: "article", label: "先读一篇" },
      { target: "article", label: "查看路线", activity_id: route.activity_id },
    ],
    via: "discover",
    focus: [],
  };
  event.phases[0]!.guide = guide;
  activity.modules = [route, notice];
  return { event, activity, sources, guide, route, notice };
}

it("未手排时图文按创建顺序展示，未指定编号的按钮和小步骤优先选可读的第一份", async () => {
  const { event, sources, activity, guide, route, notice } = articles();
  const extra = field("article");
  activity.modules.push(extra);
  for (const settings of [undefined, { hidden: ["icebreaker" as const], order: [] }]) {
    event.settings.entrances = settings;
    const body = await (await visit(sources)).json();
    const page = MemberHome.parse(body);
    expect(body).toEqual(page);
    expect(
      page.slots.filter((slot) => slot.kind === "article").map((slot) => slot.instance_id),
    ).toEqual([route.activity_id, notice.activity_id, extra.activity_id]);
    expect(page.main).toMatchObject({
      button: { ...guide.button, activity_id: notice.activity_id },
      steps: [{ activity_id: notice.activity_id }, { activity_id: route.activity_id }],
    });
  }
});

it("主按钮指定编号时仍指向未到时间的图文，手排后未指定编号的引导跟随排在前面的图文", async () => {
  const { event, sources, guide, route, notice } = articles();
  guide.button.activity_id = route.activity_id.toUpperCase();
  const selected = await read(sources);
  expect(selected.main.button).toMatchObject({
    activity_id: route.activity_id,
    label: "查看开放时间",
  });
  delete guide.button.activity_id;
  event.settings.entrances = { order: [route.activity_id, notice.activity_id] };
  const saved = await read(sources);
  expect(saved.main.button).toEqual(selected.main.button);
  expect(saved.main.steps[0]?.activity_id).toBe(route.activity_id);
});
