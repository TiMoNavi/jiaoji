// 只在本机固定响应中试选，文件、链接、账号和对话均为虚构，不访问外部地址或模型。
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { setup, finish, origin } from "./backend.mjs";
import { me } from "./fixtures.mjs";

const api = "/me/profile/first-step";
const idFor = (n) => "5907c6b8-e4ca-4533-812d-" + String(n).padStart(12, "0");
const sample = "https://paper.example.invalid/bridge?source=private-note";
const button = (root, name) => root.getByRole("button", { name, exact: true });
const dialog = (page) => page.getByRole("dialog", { name: "AI 可以读哪些访谈资料？" });
const turns = (test) => test.calls.filter((row) => row.key.endsWith("/turns"));

async function open(test, card) {
  const { page } = test;
  test.threads.set("paper", "profile");
  await page.addInitScript(
    ({ id, card }) => {
      const entry = card
        ? { kind: "upload", id: 1, round: 1, kinds: ["link"], hint: "请交一份作品" }
        : { kind: "me", id: 1, text: "我在做纸桥" };
      const saved = { conversationId: "paper", round: 1, entries: [entry] };
      sessionStorage.setItem("jiaoji-interview-step:" + id + ":global", "chat");
      localStorage.setItem("jiaoji-agent:profile:" + id, JSON.stringify(saved));
      localStorage.setItem("jiaoji-onboarding-handoff:" + id + ":paper", "local");
    },
    { id: me.id, card },
  );
  await page.goto(origin + "/chat");
  await button(page, "访谈资料").waitFor();
}

async function mockSelection(test) {
  const doc = { id: idFor(1), kind: "file", title: "折页工作室简历.pdf", status: "ready" };
  const link = { id: idFor(2), kind: "link", title: sample, status: "ready" };
  const materials = [
    doc,
    { ...link, id: idFor(3) },
    link,
    { ...doc, id: idFor(4), status: "failed" },
  ];
  const state = {
    ...test.data[api],
    draft_version: 7,
    material_ids: [doc.id],
    materials_unavailable: false,
    materials,
  };
  const changes = [];
  test.data["/materials/links"] = link;
  test.data["/materials"] = { items: materials };
  await test.page.route(origin + "/api" + api, async (route) => {
    const req = route.request();
    if (req.method() === "PUT") {
      const body = req.postDataJSON();
      changes.push(body);
      if (test.faults.has(api))
        return route.fulfill({
          status: 409,
          json: { error: { code: "version_conflict", message: "草稿已更新" } },
        });
      state.draft_version++;
      state.material_ids = body.material_ids;
    }
    await route.fulfill({ json: state });
  });
  return changes;
}

async function upload(page, card) {
  if (card) {
    const panel = page.getByRole("region", { name: "上传资料" });
    await panel.getByLabel("链接", { exact: true }).fill(sample);
    await button(panel, "添加").click();
    await button(panel, "核对访谈资料").click();
  } else {
    await button(page, "添加链接、图片或简历").click();
    await page.getByText("贴作品链接", { exact: true }).click();
    await page.getByLabel("链接地址").fill(sample);
    await button(page, "添加").click();
    await button(page, "发送").click();
  }
}

async function selection(test) {
  const { page } = test;
  const modal = dialog(page);
  const items = modal.getByRole("checkbox");
  await items.first().waitFor();
  assert.equal(await items.count(), 3);
  assert(await items.first().isChecked());
  assert(await items.nth(1).isChecked());
  assert.equal(await items.last().isChecked(), false);
  assert.doesNotMatch(await modal.innerText(), /private-note/);
  const bounds = await modal.boundingBox();
  assert(bounds.x >= 0 && bounds.x + bounds.width <= page.viewportSize().width);
  assert.equal(await modal.evaluate((element) => element.scrollWidth <= element.clientWidth), true);
  assert.equal(turns(test).length, 0);
}

async function failedUpload(test) {
  const { page, faults } = test;
  const composer = page.locator(".tp-composer textarea:not([aria-hidden])").first();
  const note = "我参与过纸桥设计";
  await composer.fill(note);
  faults.add("/materials/links");
  await upload(page, false);
  await page
    .getByText(/资料暂时无法读取|项资料提交失败/)
    .first()
    .waitFor();
  assert.equal(await composer.inputValue(), note);
  assert.doesNotMatch(await page.locator(".tp-chat").innerText(), /private-note/);
  assert.equal(turns(test).length, 0);
  assert.equal(await dialog(page).count(), 0);
  faults.delete("/materials/links");
  await composer.fill("");
}

async function postpone(page, card) {
  const modal = dialog(page);
  await button(modal, "稍后再选").click();
  if (!card) return button(page, "继续确认").click();
  assert.equal(await button(page, "继续确认").count(), 0);
  await button(page, "访谈资料").click();
  await modal.getByRole("checkbox").first().waitFor();
  assert.equal(await modal.getByRole("checkbox", { checked: true }).count(), 1);
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "hidden" });
  await button(page, "核对访谈资料").click();
}

async function submit(test, changes, card) {
  const { page } = test;
  const modal = dialog(page);
  await postpone(page, card);
  assert.deepEqual(changes, []);
  test.faults.add(api);
  await button(modal, "确认并继续访谈").click();
  await modal.getByRole("alert").waitFor();
  assert.equal(turns(test).length, 0);
  test.faults.delete(api);
  await button(modal, "重新读取").click();
  await modal.getByRole("checkbox", { name: /工作室/ }).uncheck();
  await button(modal, "确认并继续访谈").click();
  await page.getByText("你做过的地图。", { exact: false }).first().waitFor();
  assert.deepEqual(changes, [
    { draft_version: 7, material_ids: [idFor(1), idFor(2)] },
    { draft_version: 7, material_ids: [idFor(2)] },
  ]);
  assert.equal(turns(test).length, 1);
  assert.match(turns(test)[0].body, /1 份/);
  assert.doesNotMatch(turns(test)[0].body, /private-note|example\.invalid|工作室|material_ids/);
  await button(page, "访谈资料").click();
  await modal.getByRole("checkbox", { checked: true }).uncheck();
  await button(modal, "保存选择").click();
  await modal.waitFor({ state: "hidden" });
  assert.deepEqual(changes.at(-1), { draft_version: 8, material_ids: [] });
  assert.equal(turns(test).length, 1);
}

const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
  headless: true,
});
try {
  for (const width of [390, 1440]) {
    for (const card of [false, true]) {
      const test = await setup(browser, { width, height: width === 390 ? 844 : 900 });
      try {
        const changes = await mockSelection(test);
        await open(test, card);
        if (!card) await failedUpload(test);
        await upload(test.page, card);
        await selection(test);
        await submit(test, changes, card);
        console.info(width, card ? "上传卡片" : "输入框", "选择、冲突重试、撤回通过");
      } finally {
        await finish(test);
      }
    }
  }
} finally {
  await browser.close();
}
