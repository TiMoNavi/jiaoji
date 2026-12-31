import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { button } from "../creation-flow.mjs";
import { origin } from "./backend.mjs";
import { ready } from "./capture.mjs";
import { replacementCode } from "./management-fixtures.mjs";
import { invitationCode } from "./scenes/scan.mjs";
import { site } from "./scenes/stage.mjs";

const path = "/e/" + replacementCode;
const qr = (area) => area.locator('svg path[shape-rendering="crispEdges"]').getAttribute("d");

async function checkHeading(page, dialog, name) {
  await dialog.waitFor();
  await ready(page);
  // 截图助手和 click 都可能先滚动，掩盖弹窗初次打开时标题或关闭按钮被遮住的问题。
  const title = dialog.getByRole("heading", { name, exact: true });
  for (const item of [title, button(dialog, "关闭")]) {
    const visible = await item.evaluate((node) => {
      const box = node.getBoundingClientRect();
      const frame = node.closest("dialog").getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return (
        box.top >= Math.max(frame.top, 0) &&
        box.bottom <= Math.min(frame.bottom, innerHeight) &&
        box.left >= Math.max(frame.left, 0) &&
        box.right <= Math.min(frame.right, innerWidth) &&
        node.contains(hit)
      );
    });
    assert(visible, name + "打开时看不到" + (await item.innerText()));
  }
}

async function checkCopy(page, invitation, title) {
  const message = await invitation.locator(".org-note").innerText();
  assert(message.includes(title) && message.includes(origin + path));
  await page.evaluate(() => {
    let copied;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text) => {
          copied = text;
        },
        readText: async () => copied,
      },
    });
  });
  try {
    for (const [name, expected] of [
      ["复制邀请码", replacementCode],
      ["复制链接", origin + path],
      ["复制这段话", message],
    ]) {
      await button(invitation, name).click();
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), expected);
    }
  } finally {
    await page.evaluate(() => {
      delete navigator.clipboard;
    });
  }
}

async function checkPreview({ page, state, picture }, outer, codeImage) {
  const open = button(outer.locator(".org-poster"), "看邀请页");
  const before = page.url();
  const entry = await page.evaluate(() => window.navigation?.currentEntry?.key);
  const start = state.test.requests.length;
  await open.click();
  const preview = page.getByRole("dialog", { name: "邀请页预览", exact: true });
  const content = preview.getByRole("region", { name: "邀请页内容" });
  await content.waitFor();
  await checkHeading(page, preview, "邀请页预览");
  const { title, description } = state.event.info;
  await content.getByRole("heading", { name: title, exact: true }).waitFor();
  await content.locator(".ev-about").getByText(description, { exact: true }).waitFor();
  assert.equal(await content.locator(".ev-invite-code").innerText(), replacementCode);
  assert.equal(await qr(content), codeImage);
  assert.equal(await content.getByRole("tab", { name: "现场" }).count(), 0);
  assert(await button(content, "申请参加").isDisabled());
  assert.equal(await content.locator("form,button:enabled,a[href]").count(), 0);
  assert(
    state.test.requests
      .slice(start)
      .some(
        (request) =>
          request.signed &&
          request.path === "/api/invites/" + replacementCode &&
          request.status === 200,
      ),
  );
  assert.equal(page.url(), before);
  await picture("invitation-preview");
  await button(preview, "关闭").click();
  await preview.waitFor({ state: "hidden" });
  await outer.waitFor();
  // 关闭时先收起弹窗，再异步后退到同一地址。等原历史记录和画面恢复后再查焦点。
  if (entry)
    await page.waitForFunction((key) => window.navigation.currentEntry?.key === key, entry);
  await ready(page);
  assert.equal(page.url(), before);
  assert(await open.evaluate((node) => node === document.activeElement));
}

async function checkPoster({ page, picture }, outer, codeImage) {
  const open = button(outer.locator(".org-poster"), "海报与二维码");
  await open.click();
  const poster = page.getByRole("dialog", { name: "活动海报", exact: true });
  const download = poster.getByRole("link", { name: "下载图片", exact: true });
  await download.waitFor();
  const image = poster.locator("img");
  await image.evaluate((node) => node.decode());
  assert.deepEqual(
    await image.evaluate((node) => [node.naturalWidth, node.naturalHeight]),
    [1080, 1920],
  );
  assert.equal(await qr(poster), codeImage);
  // 现有像素解码器只接受本机示例域名。直接用回环地址时仍检查三处二维码和下载原图。
  if (origin === site) await invitationCode(image, path);
  await picture("invitation-poster");
  const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
  try {
    const png = await readFile(await file.path());
    const source = await image.getAttribute("src");
    assert(source.startsWith("data:image/png;base64,"));
    assert(png.equals(Buffer.from(source.split(",")[1], "base64")), "下载的海报与预览不符");
  } finally {
    await file.delete();
  }
  await button(poster, "关闭").click();
  await poster.waitFor({ state: "hidden" });
  await outer.waitFor();
  await ready(page);
  assert(await open.evaluate((node) => node === document.activeElement));
}

export async function invitationPoster(ctx) {
  const { page, state, picture } = ctx;
  const outer = page.getByRole("dialog", { name: "发邀请", exact: true });
  await checkHeading(page, outer, "发邀请");
  assert.deepEqual(state.writes, ["POST " + state.base + "/publish"]);
  await picture("invitation-open");
  await picture("published", "#event-invite");
  const invitation = outer.locator("#event-invite");
  const print = outer.locator(".org-print");
  const previous = await qr(print);
  await button(invitation, "复制邀请码").waitFor();
  await button(invitation, "复制链接").waitFor();
  await button(invitation, "换一个邀请码").click();
  await button(invitation, "确认换码").click();
  await invitation.getByText(replacementCode, { exact: true }).waitFor();
  await invitation.getByText(origin + path, { exact: true }).waitFor();
  const updated = await qr(print);
  assert(previous && updated && previous !== updated, "换码后海报二维码没有更新");
  await checkPreview(ctx, outer, updated);
  await checkCopy(page, invitation, state.event.info.title);
  await checkPoster(ctx, outer, updated);
  await button(outer, "关闭").click();
  await outer.waitFor({ state: "hidden" });
  assert.equal(new URL(page.url()).hash, "#event-overview");
  const activity = page.locator("#event-top").getByRole("link", { name: "看活动页", exact: true });
  assert.equal(await activity.getAttribute("href"), path);
  assert.deepEqual(state.writes, [
    "POST " + state.base + "/publish",
    "POST " + state.base + "/code",
  ]);
}
