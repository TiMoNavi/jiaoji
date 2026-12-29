import { check } from "../../invitation-live-api.mjs";
import { button, click, label, until, visit } from "../revision/sandbox.mjs";
import { send } from "../revision/event.mjs";
import {
  bar,
  center,
  contactPath,
  locked,
  readImage,
  section,
  visibleImage,
} from "./contact-proof.mjs";

const base = "/api/me/contact-qrs";
const fresh = { kind: "wechat", title: "微信二维码", shared: true, color: "#174939" };
const historical = { kind: "social", title: "社交媒体二维码", shared: false, color: "#60346a" };

// 棋格没有码制、定位标记或任何编码数据。中心留白后平铺“示意”两字。
async function example(page, code) {
  const data = await page.evaluate((color) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 360;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, 360, 360);
    ctx.fillStyle = color;
    for (let x = 0; x < 16; x++)
      for (let y = 0; y < 16; y++)
        if ((x + y) % 2 === 0) ctx.fillRect(20 + x * 20, 20 + y * 20, 20, 20);
    ctx.fillStyle = "#fff";
    ctx.fillRect(60, 120, 240, 120);
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "bold 76px Microsoft YaHei, sans-serif";
    ctx.fillText("示意", 180, 184);
    return canvas.toDataURL("image/png").split(",")[1];
  }, code.color);
  const bytes = Buffer.from(data, "base64");
  check(bytes.length > 100 && bytes.length < 1024 ** 2, "示意图大小不合要求");
  return { ...code, bytes };
}

async function readSetting(person, kind) {
  const settings = await send(person, base + "/settings");
  check(settings.user_id === person.id, "打开了其他人的联系设置");
  return settings.items.find((item) => item.kind === kind);
}

function chooser(page, title) {
  return page.getByRole("combobox", { name: "谁能看到" + title, exact: true });
}

async function change(page, title, name) {
  const control = chooser(page, title);
  await control.click();
  await page.getByRole("option", { name, exact: true }).click();
  await label(control, name).waitFor();
}

async function settings(person) {
  const { page } = person;
  await page.bringToFront();
  await visit(page, "/me#contacts");
  await label(page.locator(".mp-contacts"), person.contact).waitFor();
  await page.locator(".mp-codes").waitFor();
  await page
    .locator(".mp-page .mp-head")
    .evaluate((node) => node.scrollIntoView({ block: "start", behavior: "instant" }));
}

export async function addExamples(person, legacy, hold) {
  const { page } = person;
  const image = await example(page, legacy ? fresh : { ...fresh, color: "#264784" });
  person.codes = [image];
  if (legacy) {
    const old = await example(page, historical);
    person.codes.push(old);
    await send(person, base + "/" + old.kind, "PUT", 200, old.bytes);
    const saved = await readSetting(person, old.kind);
    check(saved.legacy && saved.audience === "owner", "未标注受众的旧图不应对外开放");
  }
  await settings(person);
  const picker = page
    .locator(".mp-codes input[type=file]")
    .and(page.getByLabel(image.title, { exact: true }));
  await button(page, "上传" + image.title).waitFor();
  await picker.setInputFiles({ name: "example.png", mimeType: "image/png", buffer: image.bytes });
  await label(chooser(page, image.title), "好友可见").waitFor();
  const saved = await readSetting(person, image.kind);
  check(!saved.legacy && saved.audience === "connected", "新上传的默认范围并非好友可见");
  if (legacy) {
    await button(page, "让好友看到").waitFor();
    await hold(page, 0, "legacy");
  }
}

export async function privateLegacy(reader, person) {
  const panel = await send(reader, contactPath(person));
  const onlyMe = person.codes.filter((item) => !item.shared);
  check(
    onlyMe.length && onlyMe.every((code) => !panel.items.some(({ kind }) => code.kind === kind)),
    "旧图未主动开放，好友却能看到该项目",
  );
  for (const code of onlyMe)
    check(
      !(await section(reader.page).getByText(code.title, { exact: true }).count()),
      "页面提前暴露了旧图种类",
    );
}

async function verifyRow(reader, person) {
  const { page } = reader;
  await page.bringToFront();
  const shared = person.codes.filter((item) => item.shared);
  await section(page)
    .locator(".qr-list img")
    .nth(shared.length - 1)
    .waitFor();
  await center(page);
  for (const code of shared) await visibleImage(reader, person, code);
  const contact = section(page);
  const avatar = await contact.locator(".contact-portrait").boundingBox();
  const images = await contact.locator(".qr-list img").evaluateAll((rows) =>
    rows.map((img) => {
      const { y, width, height } = img.getBoundingClientRect();
      return { y, width, height };
    }),
  );
  check(images.length === shared.length && images.length > 1, "多张示意图未全部出现");
  if (page.viewportSize().width === 390) {
    check(
      images.every(
        (img) =>
          img.y === images[0].y &&
          img.y >= avatar.y + avatar.height - 1 &&
          img.width <= avatar.width &&
          img.height <= avatar.height,
      ),
      "多图需要在手机头像下方排成一行",
    );
  }
}

export async function openLegacy(reader, person, hold) {
  await settings(person);
  const old = person.codes.find((item) => !item.shared);
  await click(person.page, "让好友看到");
  await label(chooser(person.page, old.title), "好友可见").waitFor();
  const saved = await readSetting(person, old.kind);
  check(!saved.legacy && saved.audience === "connected", "旧图未按本人选择放开");
  old.shared = true;
  await hold(person.page, 0, "settings");
  await verifyRow(reader, person);
  await hold(reader.page, 0, "multiple");
  const address = await visibleImage(reader, person, old);
  await person.page.bringToFront();
  await change(person.page, old.title, "只有自己");
  old.shared = false;
  await reader.page.bringToFront();
  await section(reader.page).getByText(old.title, { exact: true }).waitFor({ state: "hidden" });
  await privateLegacy(reader, person);
  await readImage(reader, address);
}

async function verifyOutside(outsider, person, address) {
  const outside = await send(outsider, contactPath(person));
  check(
    outside.state === "different" &&
      outside.items.every((item) => !("ticket" in item) && !("value" in item)),
    "不同场的读者得到了同场开放的内容",
  );
  await readImage(outsider, address);
}

export async function verifyAudiences(reader, person, outsider, hold) {
  const image = person.codes.find((item) => item.shared);
  await settings(person);
  await change(person.page, image.title, "同场可见");
  await reader.page.bringToFront();
  await center(reader.page);
  await button(bar(reader.page), "想认识").waitFor();
  const address = await visibleImage(reader, person, image);
  await section(reader.page).locator("button[data-locked]").waitFor();
  await verifyOutside(outsider, person, address);
  await hold(reader.page, 0, "event-only");
  await person.page.bringToFront();
  await change(person.page, image.title, "只有自己");
  await change(person.page, "邮箱", "只有我可见");
  await reader.page.bringToFront();
  await until(
    () => send(reader, contactPath(person)),
    (panel) => !panel.items.length,
    "仅本人可见项目仍然出现在他人接口",
  );
  const contact = section(reader.page);
  await contact.locator(".qr-list,.contact-links").first().waitFor({ state: "hidden" });
  await contact.locator(".contact-portrait").waitFor();
  await contact.locator("#contact-heading").waitFor();
  await readImage(reader, address);
  await center(reader.page);
  await hold(reader.page, 0, "private");
  await person.page.bringToFront();
  await change(person.page, "邮箱", "好友可见");
  await change(person.page, image.title, "好友可见");
  // 设置同步回对方仍然打开的主页后才进入下一场，避免在浏览器读到响应之前中断上一次权限核对。
  await reader.page.bringToFront();
  await button(bar(reader.page), "想认识").waitFor();
  await locked(reader, person, "available");
}
