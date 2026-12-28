import assert from "node:assert/strict";
import { button } from "../checklist-actions.mjs";
import { stories } from "./publish-fixture.mjs";

// 在应用脚本前监听。所有文字比对留在浏览器内，只取计数与布尔结果。
export function observePreview({ probes, noOptions }) {
  if (window !== window.top || location.pathname !== "/chat") return;
  const counts = { signals: 0, invalid: 0, removed: false, leaked: false, succeeded: false };
  const area = ".iv-studio,.iv-sidebar,.pp-summaries,.pv-manual,.pp-share-modal";
  window.addEventListener("storage", (event) => {
    if (event.key !== "jiaoji-account-logout") return;
    if (
      event.isTrusted &&
      event.storageArea === localStorage &&
      event.oldValue === null &&
      /^\d+$/.test(event.newValue) &&
      new URL(event.url).pathname === "/publish-sample-window"
    )
      counts.signals++;
    else counts.invalid++;
  });
  function inspect() {
    const alert = document.querySelector('.paper-state[role="alert"]');
    if (alert?.textContent.includes("已收起原来的画像")) counts.removed = true;
    if (document.querySelector(".pp-share-modal")) counts.succeeded = true;
    if (noOptions && document.querySelector(".pp-summaries .pp-original")) counts.leaked = true;
    if (document.querySelector(".iv-preview .pv-manual")) counts.leaked = true;
    const text = document.body?.textContent ?? "";
    if (
      counts.removed &&
      (document.querySelector(area) || probes.some((value) => text.includes(value)))
    )
      counts.leaked = true;
    if (text.includes("松林步道")) counts.leaked = true;
    return counts;
  }
  new MutationObserver(inspect).observe(document, {
    subtree: true,
    childList: true,
    characterData: true,
  });
  window.readPublishCheck = inspect;
}

export async function monitor(page, noOptions) {
  const probes = stories.flatMap(({ text, title, summary }) => [text, title, summary]);
  await page.addInitScript(observePreview, { probes, noOptions });
}

export async function settled(page) {
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
}

export async function closed(scene, failed = false, signals = 0) {
  const { page } = scene;
  const notice = page.locator('.paper-state[role="alert"]');
  await button(notice, "重新打开画像").waitFor();
  const reason = failed ? "暂时无法确认当前账号" : "登录账号已变化";
  assert((await notice.innerText()).includes(reason + "，已收起原来的画像。"));
  await settled(page);
  assert.equal(scene.navigations, 1, "不能用新文档代替旧预览检查");
  assert(await scene.document.evaluate((original) => original === document));
  assert.equal(
    await page.locator("fieldset:has(.iv-preview),.iv-preview,.pp-share-modal").count(),
    0,
  );
  const observations = await page.evaluate(() => window.readPublishCheck());
  assert.deepEqual(observations, {
    signals,
    invalid: 0,
    removed: true,
    leaked: false,
    succeeded: false,
  });
  assert.equal(scene.second.publications.length, 0);
  assert.equal(scene.second.member["/api/account/consents"].consents[0].revokedAt, null);
}

export async function checking(scene) {
  const { page } = scene;
  const status = page.locator('.paper-state[role="status"]');
  await status.filter({ hasText: "正在核对登录账号" }).waitFor();
  const field = page.locator("fieldset[disabled][inert][hidden]:has(.iv-preview)");
  await field.waitFor({ state: "attached" });
  assert(await field.isHidden());
  assert.equal(await page.getByRole("region", { name: "预览与发布" }).count(), 0);
  const protectedControls = await field.evaluate((root) => {
    const controls = [...root.querySelectorAll(".iv-post input,.iv-post button")];
    const inactive = controls.every(
      (node) => !node.getClientRects().length && node.matches(":disabled"),
    );
    if (inactive) root.querySelector(".iv-proceed").click();
    return (
      inactive && controls.length >= 4 && !root.querySelector(".iv-preview").getClientRects().length
    );
  });
  assert(protectedControls, "身份核验中仍可使用原来的操作");
  await settled(page);
  assert(!scene.failure);
}

export async function blockStorage(page) {
  const blocked = await page.evaluate(() => {
    const deny = () => {
      throw new DOMException("已禁用", "SecurityError");
    };
    Object.defineProperty(window, "localStorage", { get: deny });
    Object.defineProperty(window, "sessionStorage", { get: deny });
    return ["localStorage", "sessionStorage"].every((key) => {
      try {
        return !window[key];
      } catch (error) {
        return error.name === "SecurityError";
      }
    });
  });
  assert(blocked, "未能模拟浏览器禁用存储");
}

export function refocus(page) {
  // 无头 Chrome 的两个标签可能同时获焦。只模拟焦点事件，storage 由另一窗口原生触发。
  return page.evaluate(() => {
    if (document.hidden) throw new Error("预览不在前台");
    window.dispatchEvent(new FocusEvent("blur"));
    window.dispatchEvent(new FocusEvent("focus"));
  });
}

export async function preview(scene, selected) {
  const { page, panel, review, first } = scene;
  await button(page, "都对，看看效果").click();
  await panel.getByRole("article", { name: "简卡预览" }).waitFor();
  await panel.locator(".iv-proceed:enabled").waitFor();
  await button(review, "让 AI 提炼短句").waitFor();
  assert.equal(await review.getByRole("checkbox").count(), 0);
  if (selected) {
    scene.actions.length = 0;
    first.expected = "draft";
    await button(review, "让 AI 提炼短句").click();
    await review.getByRole("checkbox").first().check();
    await review.getByText("已勾选 1 条。", { exact: true }).waitFor();
    assert.deepEqual(scene.actions, ["owner", "stories", "owner"]);
  }
  await settled(page);
  scene.actions.length = 0;
}

export async function sameUser({ panel, review }) {
  await panel.locator(".iv-proceed:enabled").waitFor();
  const checks = review.getByRole("checkbox");
  assert.equal(await checks.count(), stories.length);
  assert(await checks.first().isChecked());
  assert(!(await checks.nth(1).isChecked()));
  assert(!(await checks.nth(2).isChecked()));
  assert(
    await review
      .locator(".pp-original")
      .first()
      .evaluate((node, expected) => node.innerText === expected, stories[0].text),
  );
}
