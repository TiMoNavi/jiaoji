import { createRequire } from "node:module";
import { createElement } from "react";
import type * as ReactServer from "react-dom/server";
import { expect, it, vi } from "vitest";
import { blank, groups, pickTemplate, type Form } from "../src/create-event/model";
import { showEditor } from "../src/create-event/preview";
import { chooseDate } from "../src/create-event/time";
import { CreateWizard } from "../src/create-event/wizard";

const next = createRequire(createRequire(import.meta.url).resolve("next/package.json"));
const { renderToStaticMarkup } = next("react-dom/server") as typeof ReactServer;
const workflow = vi.fn();
vi.mock("../src/create-event/workflow", () => ({ useWorkflow: () => workflow() }));

function render(
  step: Form["step"],
  state: { restored?: boolean; busy?: boolean; warning?: string } = {},
) {
  const form: Form = { ...blank(), ...pickTemplate(groups[0].templates[0]), step };
  workflow.mockReturnValue({ form, ...state });
  return renderToStaticMarkup(createElement(CreateWizard, { owner: "fixture" }));
}

it.each([1, 2, 3] as const)(
  "第 %i 屏的草稿提示和重新开始始终随主按钮显示，正文里不重复",
  (step) => {
    const html = render(step);
    const [body, footer] = html.split('<footer class="ce-foot">');
    expect(body).not.toMatch(/草稿自动保存在这台设备|重新开始/);
    expect(footer).toMatch(/草稿自动保存在这台设备.*重新开始.*host-primary/);
    expect(body).toContain('tabindex="-1"');
  },
);

it("恢复时只有一个重新开始入口，正在发布时禁用，不能暂存时不声称已保存", () => {
  const restored = render(2, { restored: true });
  expect(restored).toContain("已恢复上次的草稿");
  expect(restored.match(/重新开始/g)).toHaveLength(1);
  const warning = "浏览器不能暂存草稿，请留在本页完成发布。";
  const blocked = render(3, { busy: true, warning });
  expect(blocked).toContain(warning);
  expect(blocked).not.toContain("草稿自动保存在这台设备");
  expect(blocked).toMatch(/<button[^>]*disabled=""[^>]*>重新开始/);
});

it("选日期保留已填的跨天范围，切回同一天也不会清掉结束日期", () => {
  const range = { date: "2027-04-02", through: "2027-04-03", from: "23:00", until: "01:30" };
  const form: Form = { ...blank(), ...range, mode: "fixed" };
  expect(chooseDate(form)).toMatchObject(range);
  expect(chooseDate(form, form.date)).toMatchObject(range);
  expect(chooseDate({ ...form, mode: "pending" })).toMatchObject({ mode: "fixed", ...range });
  expect(chooseDate(form, "2027-04-06").through).toBe("");
});

it("换周末快捷日期与日历改开始日期一致，跨天结束还有效就保留", () => {
  const form: Form = { ...blank(), mode: "fixed", date: "2027-04-03", through: "2027-04-05" };
  expect(chooseDate(form, "2027-04-04").through).toBe("2027-04-05");
  expect(chooseDate({ ...form, through: form.date }, "2027-04-01").through).toBe("");
});

it("第一次选日子仍可用快捷时段，已填的半段时间不会被默认值替换", () => {
  expect(chooseDate(blank(), "2027-01-02")).toMatchObject({ from: "14:00", until: "17:00" });
  const incomplete: Form = { ...blank(), mode: "fixed", from: "19:00" };
  expect(chooseDate(incomplete, "2027-01-02")).toMatchObject({ from: "19:00", until: "" });
});

it.each([true, false])("修改预览时将初始焦点交给表单，已有选择 %s", (chosen) => {
  const selected = { autofocus: false };
  const fallback = { autofocus: false };
  const fields = {
    querySelector: (selector: string) =>
      selector.includes("aria-pressed") ? (chosen ? selected : null) : fallback,
  };
  const dialog = {
    open: false,
    querySelector: (selector: string) => (selector === ".ce-fields" ? fields : null),
    showModal: vi.fn(() => {
      expect(selected.autofocus).toBe(chosen);
      expect(fallback.autofocus).toBe(!chosen);
      dialog.open = true;
    }),
  };
  showEditor(dialog as unknown as HTMLDialogElement);
  showEditor(dialog as unknown as HTMLDialogElement);
  expect(dialog.showModal).toHaveBeenCalledOnce();
});
