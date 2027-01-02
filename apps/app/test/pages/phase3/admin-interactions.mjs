import assert from "node:assert/strict";
import { shot } from "./capture.mjs";
import { button } from "./scenes/browser.mjs";
import { site } from "./scenes/stage.mjs";

const surfaces = [
  ".ec-layout",
  ".ec-panel",
  ".ec-sessions",
  ".ec-picker",
  ".ec-stack",
  ".ec-people",
  ".ec-screen",
  ".ec-projection",
  ".ec-projector[open]",
  ".ec-receipt",
  ".jr-scene",
  ".jr-paper",
].join(",");

// 仅认可同一演员、同一接口、同一状态码的预期拒绝。不屏蔽其余控制台和页面异常。
function watchRefusals(state, page, role) {
  const { errors } = state.actors.find((actor) => actor.page === page);
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const match = message.text().match(/^Failed to load resource:.*\b(403|422)\b/);
    if (!match) return;
    const refusal = state.rejections.find(
      (entry) =>
        entry.role === role &&
        !entry.logged &&
        entry.status === Number(match[1]) &&
        message.location().url === site + "/api" + entry.path,
    );
    const summary = "控制台错误 " + message.text().slice(0, 120);
    if (refusal && errors.at(-1) === summary) {
      refusal.logged = true;
      errors.pop();
    }
  });
}

async function frame(page, folder, name, target, block) {
  await page.bringToFront();
  if (target) {
    await target.waitFor();
    await target.evaluate(
      (node, position) => node.scrollIntoView({ block: position, behavior: "instant" }),
      block,
    );
  }
  const overflow = await page
    .locator(surfaces)
    .evaluateAll((nodes) =>
      nodes
        .filter((node) => node.clientWidth && node.scrollWidth > node.clientWidth + 1)
        .map((node) => node.className),
    );
  assert.deepEqual(overflow, [], name + " 现场板块超宽");
  return shot(page, folder, "admin-" + name);
}

export async function actor({ open, state, folder, images }, role) {
  const page = await open(role);
  watchRefusals(state, page, role);
  const photo = async (name, target, block = "center") => {
    images.push(await frame(page, folder, name, target, block));
  };
  return { state, page, photo, panel: page.locator(".ec-panel") };
}

export async function selected({ page, panel }, item) {
  await page.locator("#event-activity-" + item.id).waitFor();
  assert.equal(await panel.locator("header h3").innerText(), item.title);
  assert.equal(
    await page.locator('.ec-module[aria-pressed="true"] strong').innerText(),
    item.title,
  );
  assert.equal(new URL(page.url()).hash, "#event-activity-" + item.id);
}

export async function choose(ctx, item) {
  const choice = ctx.page.locator(".ec-module").filter({
    has: ctx.page.getByText(item.title, { exact: true }),
  });
  if (!(await choice.isVisible()) && (await ctx.panel.isVisible())) {
    await button(ctx.panel, "返回板块列表").click();
  }
  await choice.click();
  await selected(ctx, item);
}

export async function confirmAction(page, target, pattern, agreed = true) {
  const [message] = await Promise.all([
    page.waitForEvent("dialog").then(async (dialog) => {
      if (agreed) await dialog.accept();
      else await dialog.dismiss();
      assert.equal(dialog.type(), "confirm");
      return dialog.message();
    }),
    target.click(),
  ]);
  assert.match(message, pattern);
}

export async function save({ page, state }, target, confirmation) {
  const count = state.changes.length;
  const feedback = page.locator(".ec-response");
  if (confirmation) await confirmAction(page, target, confirmation);
  else if (typeof target === "function") await target();
  else await target.click();
  await feedback.getByText("操作已保存", { exact: true }).waitFor();
  assert.equal(state.changes.length, count + 1, "一次保存只应写一次");
  await button(feedback, "知道了").click();
  await feedback.waitFor({ state: "hidden" });
}

export async function setTimes(ctx, item, from, until) {
  const { panel } = ctx;
  const summary = panel.locator("summary").filter({ hasText: "开放安排" });
  const group = summary.locator("..");
  if ((await group.getAttribute("open")) === null) await summary.click();
  if (from) await group.getByLabel("开放时间").fill("2031-09-16T" + from);
  if (until) await group.getByLabel("截止时间").fill("2031-09-16T" + until);
  await save(ctx, button(group, "保存时间"));
  for (const [key, time] of [
    ["opens_at", from],
    ["closes_at", until],
  ]) {
    if (!time) continue;
    const expected = Date.parse("2031-09-16T" + time + ":00+08:00");
    assert.equal(Date.parse(item.config[key]), expected, "应按活动时区保存");
    assert((await summary.innerText()).includes(time));
  }
  await summary.click();
}

export const personRow = (page, name) => page.locator(".ec-people > li").filter({ hasText: name });
