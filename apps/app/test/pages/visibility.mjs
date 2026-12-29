import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setup, origin, finish } from "./backend.mjs";
import { date, me } from "./fixtures.mjs";
import { preparePreview, previewPanel } from "./phase3/wizard.mjs";
import { plainProof, savePlainImage, checkPrivateProof } from "./phase3/share-image.mjs";

const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const publishPath = "/me/profile/publish";
const consent = (scope) => scope.getByRole("checkbox", { name: /本次发布允许未登录访客/ });

async function openChat({ page, data, threads }) {
  threads.set("sample", "profile");
  await page.addInitScript((id) => {
    const entries = ["地图", "纸艺", "合作"].map((text, index) => ({
      id: index + 1,
      kind: "me",
      text,
    }));
    const saved = { conversationId: "sample", round: entries.length, entries };
    const serialize = XMLSerializer.prototype.serializeToString;
    XMLSerializer.prototype.serializeToString = function (node) {
      const paper = node.querySelector?.(".share-sheet");
      if (paper) {
        window.exportText = paper.textContent;
        window.exportCode = !!paper.querySelector(".sheet-code svg path");
      }
      return serialize.call(this, node);
    };
    localStorage.setItem("jiaoji-agent:profile:" + id, JSON.stringify(saved));
    localStorage.setItem("jiaoji-onboarding-handoff:" + id + ":sample", "local");
  }, me.id);
  await page.route(/\/api\/avatars\/linhe\?v=\d+$/, (route) =>
    route.fulfill({ status: 404, body: "" }),
  );
  data["/account/consents"].consents = [{ purpose: "match", revokedAt: date }];
  await preparePreview(page, data);
  await page.goto(origin + "/chat?step=review");
}

function result(data, allow) {
  const source = data["/profiles/shiori/page"].profile;
  const published = {
    ...source,
    owner: {
      displayName: me.display_name,
      handle: me.handle,
      avatar: { src: "/api/avatars/linhe?v=100", alt: "头像" },
    },
  };
  const personal = {
    ...published,
    facts: published.facts.map((fact) => ({
      ...fact,
      audience: "owner",
      data: { headline: "只有自己能看见" },
    })),
  };
  const publication = { ...published, meta: { view: "anyone", publishedNo: 1, updatedAt: date } };
  data["/me"] = {
    ...me,
    profile_published_at: date,
    public_page: allow,
    share_path: allow ? "/p/linhe" : null,
  };
  data["/profiles/linhe/page"] = { profile: publication, viewer: "anyone" };
  data[publishPath] = {
    ...data["/me/profile/draft"],
    published_no: allow ? 1 : 2,
    profile: personal,
    public_page: allow,
    public_profile: allow ? publication : null,
  };
  data["/me/profile/draft"] = {
    ...data["/me/profile/draft"],
    profile: personal,
    published_no: allow ? 1 : 2,
  };
}

async function tryAgain(test, panel) {
  test.faults.add(publishPath);
  await consent(panel).check();
  await button(panel, "确认并发布").click();
  await panel.getByRole("alert").filter({ hasText: "模拟服务繁忙" }).waitFor();
  assert.equal(await consent(panel).isChecked(), false);
  assert.equal(await test.page.getByRole("dialog", { name: "发布好了" }).count(), 0);
  test.faults.delete(publishPath);
}

async function inspectDownload(page, download) {
  assert.equal(download.suggestedFilename(), "交集-林禾.png");
  assert.equal(await download.failure(), null);
  const bytes = await readFile(await download.path());
  assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(bytes.readUInt32BE(16), 1080);
  const content = await page.evaluate(async (encoded) => {
    const image = new Image();
    image.src = "data:image/png;base64," + encoded;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 390;
    canvas.height = Math.round((image.height * 390) / image.width);
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let ink = 0;
    let last = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] !== 255) throw new Error("图片背景有缺口");
      if (pixels[i] >= 160) continue;
      ink++;
      last = Math.floor(i / 4 / canvas.width);
    }
    return { ink, empty: canvas.height - last, text: window.exportText };
  }, bytes.toString("base64"));
  assert(content.ink > 500 && content.empty < 140);
  assert.match(content.text, /用地图记录街巷/);
  assert.match(content.text, /交集/);
  assert.doesNotMatch(content.text, /只有自己能看见|黑客松|联系方式/);
}

async function checkImage({ page, faults }, dialog) {
  faults.add("/profiles/linhe/page");
  const proof = await plainProof(page, button(dialog, "分享给朋友"));
  await proof.getByRole("status").filter({ hasText: "暂时无法分享" }).waitFor();
  await button(proof, "关闭分享版").click();
  faults.delete("/profiles/linhe/page");
  await dialog.locator('img[src="/avatars/default-circle.png"]').first().waitFor();
  await inspectDownload(page, await savePlainImage(page, button(dialog, "保存长图")));
}

async function revokedImage({ page, data }, dialog) {
  const key = "/profiles/linhe/page";
  const { profile } = data[key];
  const avatar = "**/api/avatars/linhe?v=100";
  let changed = false;
  const switchVersion = async (route) => {
    if (route.request().resourceType() === "fetch") {
      changed = true;
      data[key] = {
        viewer: "anyone",
        profile: { ...profile, meta: { ...profile.meta, publishedNo: 3 } },
      };
    }
    return route.fallback();
  };
  await page.route(avatar, switchVersion);
  const downloads = [];
  const record = () => downloads.push(true);
  page.on("download", record);
  try {
    await plainProof(page, button(dialog, "保存长图"));
    await dialog.getByRole("status").filter({ hasText: "公开内容已变化" }).waitFor();
    assert(changed);
    assert.equal(downloads.length, 0);
  } finally {
    page.off("download", record);
    await page.unroute(avatar, switchVersion);
  }
}

function checkPublications(calls, draftVersion) {
  const sent = calls
    .filter((call) => call.key === publishPath)
    .map((call) => JSON.parse(call.body));
  assert.equal(sent.length, 3);
  const [first, retried, changed] = sent;
  assert.match(
    first.request_id,
    /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,
  );
  assert.match(
    changed.request_id,
    /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,
  );
  assert.deepEqual(first, {
    owner_id: me.id,
    public_page: true,
    draft_version: draftVersion,
    request_id: first.request_id,
  });
  assert.deepEqual(retried, first);
  assert.notEqual(first.request_id, changed.request_id);
  assert.deepEqual(changed, {
    owner_id: me.id,
    public_page: false,
    draft_version: draftVersion,
    request_id: changed.request_id,
  });
}

async function shareLayer(page, dialog) {
  assert(await dialog.evaluate((element) => element.matches(":modal")));
  const clipped = await dialog.locator(".tp-share").evaluate((surface) => {
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
    return (
      getComputedStyle(surface).clipPath !== "none" ||
      getComputedStyle(surface.querySelector(".tp-share-actions")).opacity !== "1"
    );
  });
  assert.equal(clipped, false);
  // 原生模态层暂时接管点击和键盘，动画未结束时也不能点进下层聊天记录。
  const target = button(dialog, "保存长图");
  assert(
    await target.evaluate((el) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      return el
        .closest("dialog")
        .contains(document.elementFromPoint(left + width / 2, top + height / 2));
    }),
  );
  await button(dialog, "完整画像").click();
  const close = button(page, "关闭画像");
  await close.waitFor();
  await close.click();
  await close.waitFor({ state: "hidden" });
  await target.waitFor();
}

function confirmedDraft(data) {
  const profile = data["/profiles/shiori/page"].profile;
  const owner = { displayName: me.display_name, handle: me.handle };
  data["/me/profile/draft"] = {
    ...data["/me/profile/draft"],
    draft_version: 17,
    profile: { ...profile, owner, meta: { view: "owner", draftVersion: 17, updatedAt: date } },
  };
}

async function publicThenPrivate(test) {
  const { page, data, calls } = test;
  confirmedDraft(data);
  await openChat(test);
  const panel = await previewPanel(page);
  const match = panel.getByRole("checkbox", { name: /允许同场的人用 AI/ });
  await match.waitFor();
  assert.equal(await match.isChecked(), false);
  assert.equal(await consent(panel).isChecked(), false);
  await tryAgain(test, panel);
  await consent(panel).check();
  result(data, true);
  await button(panel, "确认并发布").click();
  const dialog = page.getByRole("dialog", { name: "发布好了" });
  await button(dialog, "分享给朋友").waitFor();
  assert.match(await dialog.innerText(), /用地图记录街巷/);
  assert.doesNotMatch(await dialog.innerText(), /只有自己能看见/);
  await shareLayer(page, dialog);
  await checkImage(test, dialog);
  await checkPrivateProof(page, button(dialog, "分享给朋友"), data);
  await revokedImage(test, dialog);
  await button(dialog, "返回修改").click();
  await dialog.waitFor({ state: "hidden" });
  const updated = await previewPanel(page);
  assert.equal(await consent(updated).isChecked(), false);
  result(data, false);
  await button(updated, "确认并发布").click();
  await button(dialog, "完整画像").waitFor();
  assert.doesNotMatch(await dialog.innerText(), /复制链接|分享给朋友|保存长图/);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  checkPublications(calls, 17);
  assert(
    !calls.some((call) => call.key === "/account/consents/match" || call.key.endsWith("/turns")),
  );
}

async function contactOptions({ page, data }) {
  data["/me"] = { ...me, profile_published_at: date, share_path: "/p/linhe", public_page: false };
  await page.goto(origin + "/me#account");
  await page.getByText("登录方式", { exact: true }).waitFor();
  assert.equal(await button(page, "复制主页链接").count(), 0);
  await page.locator(".mp-tabs").getByText("联系方式", { exact: true }).click();
  await button(page, "添加联系方式").click();
  const box = page.locator(".mp-add").getByRole("combobox", { name: /谁能看到/ });
  assert.match(await box.innerText(), /好友可见/);
  await box.click();
  const options = page.getByRole("option");
  await options.first().waitFor();
  assert.deepEqual(await options.allTextContents(), [
    "只有我可见",
    "好友可见",
    "同一场活动的人可见",
    "所有登录用户可见",
  ]);
  await options.last().click();
  assert.match(await box.innerText(), /所有登录用户可见/);
}

async function reader({ page, data }) {
  const who = "/profiles/shiori";
  for (const enabled of [true, false]) {
    data[who] = { ...data[who], public_page: enabled };
    await page.goto(origin + "/p/shiori");
    await page.getByText("用地图记录街巷", { exact: false }).first().waitFor();
    assert.equal(await page.locator(".paper-toolbar strong").textContent(), "知遥");
    await page.locator(".profile-paper").getByText("知遥", { exact: true }).first().waitFor();
    await button(page, "想认识").waitFor();
    assert.equal(await button(page, "复制链接").count(), Number(enabled));
  }
}

async function scannedHome({ page, data, calls }) {
  const key = "/profiles/shiori";
  const original = data[key + "/page"].profile;
  const profile = { ...original, meta: { view: "anyone", updatedAt: date, publishedNo: 1 } };
  data[key + "/page"] = { viewer: "anyone", profile };
  const start = calls.length;
  await page.goto(origin + "/p/shiori?view=share");
  await button(page, "复制链接").waitFor();
  assert.doesNotMatch(await page.locator("main").innerText(), /demo_contact_001/);
  assert(calls.slice(start).some((call) => call.key === key + "/page"));
  assert(!calls.slice(start).some((call) => call.key === key), "扫码不能读取含联系方式的登录版");
  assert(!calls.slice(start).some((call) => call.key === key + "/contacts"));
  assert.equal(await page.locator(".profile-document #contact").count(), 0);
}

// 撤回与打开链接同时发生。摘要和正文不在同一时刻返回，不允许拼出旧页。
async function withdrawal({ page, data, withdrawn, faults }) {
  const key = "/profiles/shiori";
  data[key] = {
    ...data[key],
    public_page: true,
    contacts: [{ kind: "wechat_id", label: "联系", value: "demo_contact_001" }],
  };
  for (const unavailable of [key + "/page", key]) {
    withdrawn.add(unavailable);
    await page.goto(origin + "/p/shiori");
    await page.getByText("暂时没有可查看的画像").waitFor();
    assert.doesNotMatch(
      await page.locator("main").innerText(),
      /知遥|demo_contact_001|用地图记录街巷|复制链接/,
    );
    withdrawn.delete(unavailable);
  }
  data[key].published_at = "2027-06-14T07:12:10.000Z";
  await page.goto(origin + "/p/shiori");
  await page.getByText("画像刚刚更新", { exact: false }).waitFor();
  assert.doesNotMatch(
    await page.locator("main").innerText(),
    /知遥|用地图记录街巷|demo_contact_001/,
  );
  data[key].published_at = date;
  faults.add(key);
  await page.goto(origin + "/p/shiori");
  await page.getByText("模拟服务繁忙", { exact: false }).waitFor();
  assert.doesNotMatch(await page.locator("main").innerText(), /知遥|用地图记录街巷/);
  faults.delete(key);
  await button(page, "重试").click();
  await page.getByText("用地图记录街巷", { exact: false }).first().waitFor();
}

const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || "chrome",
  headless: true,
});
try {
  for (const width of [1440, 390]) {
    for (const reducedMotion of ["reduce", "no-preference"]) {
      const test = await setup(browser, { width, height: width === 390 ? 844 : 900 });
      try {
        await test.page.emulateMedia({ reducedMotion });
        if (reducedMotion === "reduce") await withdrawal(test);
        if (reducedMotion === "reduce") console.info(width, "withdrawal");
        await publicThenPrivate(test);
        console.info(width, "publish", reducedMotion);
        if (reducedMotion !== "reduce") continue;
        await contactOptions(test);
        console.info(width, "contacts");
        await reader(test);
        await scannedHome(test);
        console.info(width, "reader");
      } finally {
        await finish(test);
      }
    }
  }
} finally {
  await browser.close();
}
