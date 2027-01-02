import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

export const title = "江畔造物黑客松";
export const newAddress = "江畔工坊二楼 · 靠江展厅";
export const teamName = "慢行指南针";
export const projectName = "转角路标";
export const sessionTitle = "沿江步道试走与组队";
export const taskTitle = "展示一次转角提示";
export const prize = "江畔手绘地图";
export const admitted = ["maker", "partner", "judge", "visitor", "later"];
export const button = (scope, name) => scope.getByRole("button", { name, exact: true });
export const click = (scope, name) => button(scope, name).click();
export const exact = (scope, text) => scope.getByText(text, { exact: true });
export const field = (scope, name) => scope.getByLabel(name, { exact: true });

export async function part(c, id, run) {
  const parts = (c.state.organizing ??= {});
  if (parts[id]) return;
  await run(c);
  parts[id] = true;
  await c.save();
}

export async function shot(c, role, id, caption, target) {
  if (target) {
    await target.waitFor();
    await target.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
  }
  await c.shot(role, id, caption);
}

export async function until(read, accepts, message) {
  const stop = Date.now() + 30_000;
  let value;
  do {
    value = await read();
    if (accepts(value)) return value;
    await delay(750);
  } while (Date.now() < stop);
  assert.fail(message);
}

export const eventPath = (c) => "/api/events/" + c.state.hack.id;

export async function listBoards(c, role = "host") {
  const { items } = await c.read(role, eventPath(c) + "/activities");
  return Object.fromEntries(items.map((item) => [item.kind, item]));
}

export async function dashboard(c, anchor = "overview") {
  const { manage } = c.state.hack;
  const page = await c.login("host", manage);
  const hash = "#event-" + anchor;
  await page.locator(".console-tabs").waitFor();
  if (new URL(page.url()).hash === hash) return page;
  const tab = page.locator('.console-tabs a[href="' + hash + '"]');
  if (await tab.isVisible()) await tab.click();
  else await c.go("host", manage + hash);
  return page;
}

export async function editBoard(c, kind) {
  const page = await dashboard(c, "activities");
  const board = (await listBoards(c))[kind];
  assert(board, "本场尚未配置 " + kind);
  const row = page.locator(".ec-picker .ec-module").filter({ has: exact(page, board.title) });
  await row.click();
  const panel = page.locator("#event-activity-" + board.id);
  await panel.getByRole("heading", { name: board.title, exact: true }).waitFor();
  return panel;
}

export async function home(c, role) {
  const { id, home } = c.state.hack;
  const page = await c.login(role, home);
  await page.locator('main.mh[data-event-id="' + id + '"] .mh-more').waitFor();
  return page;
}

export async function enterBoard(c, page, kind) {
  const slot = page.locator('.mh-slot[data-kind="' + kind + '"]');
  const feedback = button(page.locator(".mh-more"), "活动反馈");
  if (kind === "feedback" && (await feedback.isVisible())) await feedback.click();
  else {
    if (!(await slot.isVisible())) await page.locator(".mh-slot[aria-haspopup=dialog]").click();
    await slot.click();
  }
  return openedBoard(c, page, kind);
}

export async function openedBoard(c, page, kind) {
  await page.waitForURL((url) => url.hash === "#" + kind);
  const route = new URL(page.url());
  assert.equal(route.pathname, c.state.hack.home, "入口跳转到了其他活动");
  if (kind !== "feedback")
    assert.equal(
      route.searchParams.get("activity"),
      c.state.hack.boards[kind],
      "打开的板块和主办方配置不一致",
    );
  const area = page.locator(kind === "feedback" ? ".mh-feedback" : ".ac-member");
  await area.waitFor();
  return area;
}

export async function visit(c, role, kind) {
  return enterBoard(c, await home(c, role), kind);
}

export async function download(c, target, filename) {
  const [download] = await Promise.all([
    target.page().waitForEvent("download", { timeout: 75_000 }),
    target.click(),
  ]);
  const path = c.file(filename);
  await download.saveAs(path);
  return path;
}

export async function confirm(target, expected) {
  const answer = target
    .page()
    .waitForEvent("dialog", { timeout: 30_000 })
    .then(async (dialog) => {
      const valid = dialog.type() === "confirm" && expected.test(dialog.message());
      if (valid) await dialog.accept();
      else await dialog.dismiss();
      assert(valid, "需要核对确认框的操作");
    });
  await Promise.all([answer, target.click()]);
}

export async function phase(c, key, name) {
  const page = await dashboard(c, "timeline");
  const timeline = page.locator("#event-timeline");
  const path = eventPath(c) + "/phases";
  const plan = await c.read("host", path);
  assert.equal(plan.event_id, c.state.hack.id);
  assert(!plan.ended, "活动已结束，不能再切换步骤");
  const matches = plan.phases.filter((step) => step.label === name);
  assert.equal(matches.length, 1, "请核对本场活动步骤“" + name + "”");
  const { id } = matches[0];
  if (key === "checkin") assert.equal(plan.current_phase, id);
  else assert.equal(id, c.state.hack.phaseIds[key], "步骤编号已经变化");
  await page.locator(".console-step-tools summary").filter({ hasText: "手动切换" }).click();
  const control = field(page, "指定活动步骤");
  const option = control.locator('option[value="' + id + '"]');
  const current = plan.current_phase === id;
  assert.equal(await option.textContent(), name + (current ? "（现在）" : ""));
  assert.equal(await option.isDisabled(), current);
  if (!current) {
    const index = plan.phases.indexOf(matches[0]);
    assert.equal(plan.phases[index - 1]?.id, plan.current_phase, "请核对上一步，不能跳步或回退");
    await control.selectOption(id);
    const dialog = page.getByRole("dialog", { name: "进入“" + name + "”？" });
    await click(dialog, "确认切换");
    await dialog.waitFor({ state: "hidden" });
  }
  const selected = timeline.locator('[aria-current="step"] b').filter({ hasText: name });
  await shot(c, "host", "01-phase-" + key, "主办方确认当前步骤为“" + name + "”", selected);
  const saved = await c.read("host", path);
  assert.equal(saved.current_phase, id);
  if (key !== "checkin") assert.equal(saved.manual_phase, id);
  return saved;
}

export async function notice(c, kind, text, current) {
  const page = current ?? (await home(c, "maker"));
  await until(
    () => c.read("maker", eventPath(c) + "/notifications"),
    (batch) => batch.items.some((item) => item.kind === kind && item.title === text),
    "尚未收到本场通知“" + text + "”",
  );
  await page.locator(".mh-bell").click();
  const item = page.locator(".mh-news-center .mh-news-item").filter({ hasText: text });
  await item.waitFor();
  return item;
}
