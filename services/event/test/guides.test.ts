import { expect, it } from "vitest";
import { currentGuides, phaseGuide } from "../src/guides";
import { guideExamples } from "./guides-examples";
import { expectedSlots, slotOrder } from "./guides-slots";

const slots = guideExamples.flatMap(({ templateId, phaseId }) =>
  expectedSlots(templateId, phaseId).map((slot) => ({ templateId, phaseId, ...slot })),
);

it("每种模板五段，八格共 240 个独立预期", () => {
  const templates = new Set(guideExamples.map((example) => example.templateId));
  expect(templates.size).toBe(6);
  for (const templateId of templates) {
    const rows = guideExamples.filter((row) => row.templateId === templateId);
    expect(new Set(rows.map((row) => row.phaseId)).size).toBe(5);
  }
  expect(new Set(slotOrder).size).toBe(8);
  expect(slots).toHaveLength(240);
});

function checkCopy(text: string, limit: number) {
  expect(text.trim()).not.toBe("");
  expect([...text].length).toBeLessThanOrEqual(limit);
  expect(text).not.toMatch(
    /\d|已签到|已提交|已完成|已开奖|报名通过|未读|中庭|纸桥|纸模型|车站|老招牌|散步/,
  );
}

it.each(guideExamples)("$templateId/$phaseId 保留主线、三个步骤、主按钮和找人方向", (example) => {
  const { templateId, phaseId, subject, stepTargets, button, via } = example;
  const guide = phaseGuide(templateId, phaseId);
  expect(guide.headline).toContain(subject);
  checkCopy(guide.headline, 40);
  expect(guide.steps.map((step) => step.target)).toEqual(stepTargets);
  expect(guide.button).toEqual({ label: button[0], target: button[1] });
  for (const link of [...guide.steps, guide.button]) checkCopy(link.label, 32);
  expect(guide.via).toBe(via);
  expect(guide.focus).toHaveLength(1);
});

it.each(slots)("$templateId/$phaseId 的 $target 对照机制表检查重点", (slot) => {
  const { focus } = phaseGuide(slot.templateId, slot.phaseId);
  expect(focus.includes(slot.target)).toBe(slot.focused);
  if (slot.disabled || slot.waiting) expect(slot.focused).toBe(false);
});

it("同名阶段按模板独立取值，调用方调整入口不会改写默认值", () => {
  const first = phaseGuide("academy", "checkin");
  first.steps[0]!.label = "本场安排";
  first.focus.length = 0;
  first.button.label = "本场按钮";
  const next = phaseGuide("academy", "checkin");
  expect(next.steps[0]!.label).not.toBe("本场安排");
  expect(next.focus).toEqual(["checkin"]);
  expect(next.button.label).toBe("去签到");
  expect(phaseGuide("casual", "checkin").button.label).toBe("去做画像");
});

it("旧会议晚宴、自定义键与未知模板不能默认为新模板的第一段", () => {
  for (const key of ["dinner", "team", "自定义", "", "constructor", "__proto__"]) {
    expect(() => phaseGuide("academic", key)).toThrow();
  }
  // @ts-expect-error 运行时仍要拒绝不受支持的模板。
  expect(() => phaseGuide("unknown", "pre")).toThrow();
});

it.each([
  ["hackathon", "说说哪些交流对你有用", "feedback"],
  ["forum", "说说交流是否有用", "feedback"],
  ["casual", "给喜欢的照片点赞", "album"],
] as const)("旧 %s 只校正回顾的默认末步，不改档案和主办方文案", (template, label, target) => {
  const guide = phaseGuide(template, "after");
  guide.headline = "本场自定的回顾";
  guide.steps[2] = { label, target };
  const phase = { id: "after", label: "回顾", goal: "", guide };
  const [updated] = currentGuides(template, [phase]);
  expect(updated?.guide?.steps[2]).toEqual(phaseGuide(template, "after").steps[2]);
  expect(updated?.guide?.headline).toBe("本场自定的回顾");
  expect(guide.steps[2]).toEqual({ label, target });
  guide.steps[2].label = "本场另有安排";
  expect(currentGuides(template, [phase])[0]).toBe(phase);
});

it("已有属性或明确实例的主按钮和小步，不因沿用旧文案改回模板", () => {
  const guide = phaseGuide("casual", "icebreak");
  guide.steps[1] = { target: "plaza", label: "看看破冰怎么玩" };
  guide.button = { target: "checkin", label: "去签到" };
  const phase = { id: "icebreak", label: "集合", goal: "了解大家", guide };
  const modern = { ...phase, period: "live" as const };
  expect(currentGuides("casual", [modern])[0]).toBe(modern);
  const activity_id = "8d59c86f-dea4-42fa-8ab9-64f84260d40e";
  guide.button = { ...guide.button, activity_id };
  expect(currentGuides("casual", [phase])[0]?.guide?.button).toEqual(guide.button);
  delete guide.button.activity_id;
  guide.steps[1] = { ...guide.steps[1], activity_id };
  expect(currentGuides("casual", [phase])[0]?.guide?.steps[1]).toEqual(guide.steps[1]);
});
