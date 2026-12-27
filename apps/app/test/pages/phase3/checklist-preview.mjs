import assert from "node:assert/strict";
import { button } from "./checklist-actions.mjs";
import { manual } from "./checklist-state.mjs";

const preview = (page) => page.getByRole("region", { name: "预览与发布" });
const published = (page) => page.getByRole("dialog", { name: "发布好了" });
const permission = (panel) => panel.getByRole("checkbox", { name: /本次发布允许未登录访客/ });

async function reader({ page, take }, label, name) {
  const panel = preview(page);
  await button(panel, label).click();
  const shared = label === "分享版";
  const paper = panel.locator(
    shared ? ".draft-share .share-sheet .profile-paper" : ".pv-manual .profile-paper",
  );
  await paper.getByText(manual.updated, { exact: false }).first().waitFor();
  const text = await paper.innerText();
  assert(!text.includes(manual.note));
  assert.equal(text.includes(manual.invitation), !shared);
  assert.equal(text.includes(manual.replacement), !shared);
  const photos = paper.locator('img[src*="/profile/media/"]');
  assert.equal(await photos.count(), shared ? 0 : 1);
  assert.doesNotMatch(text, /草稿仅自己可见|本场需要|shiori\.example/);
  await take("u05-preview-" + name);
  if (!shared) await take("u06-event-gallery", photos);
}

export async function readers(scope) {
  const { page, take, state } = scope;
  await button(page, "去核对画像").click();
  const review = page.locator(".iv-facts");
  await review.getByText(manual.note, { exact: false }).first().waitFor();
  await take("u05-preview-owner", review);
  await button(page, "都对，看看效果").click();
  const panel = preview(page);
  await panel.waitFor();
  for (const [label, name] of [
    ["简卡", "brief"],
    ["卡片", "card"],
  ]) {
    await button(panel, label).click();
    const sample = panel.getByRole("article", { name: label + "预览" });
    await sample.waitFor();
    assert(!(await sample.innerText()).includes(manual.note));
    await take("u05-preview-" + name);
  }
  await reader(scope, "完整画像", "event");
  await reader(scope, "分享版", "visitor");
  const share = panel.locator(".draft-share");
  const contacts = share.getByRole("group", { name: "联系方式", exact: true });
  const qr = share.getByRole("group", { name: "主页二维码", exact: true });
  await button(contacts, "去掉").click();
  assert.equal(await button(qr, "带上").getAttribute("aria-pressed"), "true");
  await button(qr, "去掉").click();
  await take("u05-share-choices", qr);
  assert.equal(state.previous.meta.publishedNo, 2);
  assert(state.previous.facts.some((row) => row.text === manual.previous));
  await permission(panel).waitFor();
}

async function open(page) {
  await button(page, "都对，看看效果").click();
  const panel = preview(page);
  const allow = permission(panel);
  await allow.waitFor();
  const update = button(panel, "确认并发布");
  await update.waitFor();
  await page.waitForFunction((node) => !node.disabled, await update.elementHandle());
  assert(!(await allow.isChecked()), "公开授权必须逐版重新勾选");
  return { panel, allow, update };
}

export async function reissue(scope) {
  const { page, state, take } = scope;
  const { panel, allow, update } = await open(page);
  await allow.check();
  await take("u07-renew-selected", allow);
  await update.click();
  const error = panel.getByRole("alert").filter({ hasText: /这次没能发布/ });
  await error.waitFor();
  assert.equal(state.previous.meta.publishedNo, 2);
  assert(state.previous.facts.some((row) => row.text === manual.previous));
  assert(!(await allow.isChecked()));
  await take("u07-failed", error);
  await allow.check();
  await update.click();
  await button(published(page), "复制链接").waitFor();
  assert.equal(state.previous.meta.publishedNo, 3);
  assert(state.previous.facts.some((row) => row.text === manual.updated));
  await button(published(page), "返回修改").click();
  await published(page).waitFor({ state: "hidden" });
  const next = await open(page);
  await take("u07-next-version", next.allow);
  await next.update.click();
  await published(page)
    .getByText(/当前没有可分享的公开版/)
    .waitFor();
  assert.equal(await button(published(page), "复制链接").count(), 0);
  assert.equal(state.account.public_page, false);
  assert.equal(state.account.share_path, null);
  assert.deepEqual(
    state.publications.map((item) => item.public_page),
    [true, true, false],
  );
  await take("u07-closed-public-link");
}
