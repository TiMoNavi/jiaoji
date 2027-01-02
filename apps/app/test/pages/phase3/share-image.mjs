import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const button = (target, name) => target.getByRole("button", { name, exact: true });

export async function emptyVisitorContact(page) {
  await page.getByRole("link", { name: "登录后申请认识", exact: true }).waitFor();
  const contact = page.locator(".profile-document #contact");
  await contact.locator("#contact-heading").waitFor();
  await contact.locator(".contact-portrait img").waitFor();
  assert.equal(await contact.locator(".qr-list,.contact-links").count(), 0);
}

// 普通主页有独立的联系栏。与导出成品等高的公开纸面是扫码打开的匿名分享版。
export async function openSharePaper(page, address) {
  await page.goto(address + "?view=share");
  await button(page, "复制链接").waitFor();
  assert.equal(await page.locator(".profile-document #contact").count(), 0);
}

function sampleContacts() {
  const first = {
    id: "ec379904-b010-4944-9a5a-c97c403304a1",
    kind: "wechat_id",
    value: "visible_demo",
    audience: "connected",
  };
  const owner = {
    ...first,
    id: "b88f667e-82f1-47aa-9724-d96536d90fc4",
    value: "private_demo",
    audience: "owner",
  };
  return { items: [first, owner] };
}

// 仅用于不录屏、不截图的 visibility.mjs。只在页面内检查虚构数据，不保存带码图片。
export async function checkPrivateProof(page, trigger, data) {
  const saved = data["/me/contacts"];
  data["/me/contacts"] = sampleContacts();
  const dialog = page.getByRole("dialog", { name: "分享版预览" });
  const downloads = [];
  const record = () => downloads.push(true);
  page.on("download", record);
  try {
    await trigger.click();
    assert.equal(await dialog.getByRole("button", { name: "带上", pressed: true }).count(), 2);
    await button(dialog, "查看长图成品").click();
    await dialog
      .getByRole("status")
      .filter({ hasText: "带上 1 条联系方式，带主页二维码" })
      .waitFor({ timeout: 45000 });
    assert(
      await page.evaluate(
        () =>
          window.exportCode &&
          window.exportText.includes("visible_demo") &&
          !window.exportText.includes("private_demo"),
      ),
    );
    await button(dialog.getByRole("group", { name: "联系方式" }), "去掉").click();
    assert.equal(await dialog.getByRole("img", { name: "分享版长图成品" }).count(), 0);
    assert.equal(await button(dialog, "确认保存长图").count(), 0);
    assert.equal(downloads.length, 0);
    await button(dialog, "关闭分享版").click();
  } finally {
    data["/me/contacts"] = saved;
    page.off("download", record);
    await page.evaluate(() => {
      delete window.exportText;
      delete window.exportCode;
    });
  }
}

// 公开走查只生成并保存去掉联系方式和主页码的版本，录屏也不会经过带码的成品。
export async function plainProof(page, trigger) {
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "分享版预览" });
  for (const name of ["联系方式", "主页二维码"]) {
    const group = dialog.getByRole("group", { name, exact: true });
    await button(group, "去掉").click();
    assert.equal(await button(group, "去掉").getAttribute("aria-pressed"), "true");
  }
  assert.equal(await button(dialog, "确认保存长图").count(), 0);
  await button(dialog, "查看长图成品").click();
  return dialog;
}

export async function savePlainImage(page, trigger) {
  const dialog = await plainProof(page, trigger);
  await dialog
    .getByRole("status")
    .filter({ hasText: "不带联系方式，不带二维码" })
    .waitFor({ timeout: 45000 });
  const preview = dialog.getByRole("img", { name: "分享版长图成品" });
  const { width, height, local } = await preview.evaluate((el) => ({
    width: el.naturalWidth,
    height: el.naturalHeight,
    local: el.src.startsWith("blob:"),
  }));
  assert(local && width === 1080 && height > 0);
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 45000 }),
    button(dialog, "确认保存长图").click(),
  ]);
  await dialog.waitFor({ state: "hidden" });
  const bytes = await readFile(await download.path());
  assert.equal(bytes.readUInt32BE(16), width);
  assert.equal(bytes.readUInt32BE(20), height);
  return download;
}

export function checkBrandedHeight(paperHeight, imageHeight) {
  // 390px 正文之外只多一行交集标识，包含上下各 20px 留白和分隔线。
  const expected = Math.ceil(((paperHeight + 69.5) * 1080) / 390);
  assert(
    Math.abs(imageHeight - expected) <= 4,
    "长图高 " + imageHeight + "，手机正文加交集标识折算 " + expected,
  );
}
