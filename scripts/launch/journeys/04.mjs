import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  assertMatch,
  button,
  dialog,
  enter,
  journal,
  mark,
  route,
  shot,
  stage,
} from "./profile/common.mjs";
import { profiles } from "./profile/people.mjs";
import { checkPaper, republish, withoutContacts } from "./profile/publication.mjs";
import { partnerPart, restrictPartnerPart } from "./profile/writing.mjs";

const owner = "partner";
const visitor = "guest";
const { headline, made, part, offer } = profiles.partner;

function checkPublicFacts(facts) {
  assert(facts.every((f) => f.audience === "public" && f.status === "confirmed"));
  assert.deepEqual(facts.map((f) => f.text).sort(), [headline, made, offer].sort());
}

async function checkPublication(c, external) {
  const account = await c.read(owner, "/api/me");
  assert(account.profile_published_at && account.public_page === external, "访客设置没有生效");
  assert.equal(account.share_path, external ? "/p/" + account.handle : null);
  await assertMatch(c, owner, true);
  const path = "/api/me/profile/preview?view=event&version=published&event_id=" + c.state.hack.id;
  const { viewer, version, profile } = await c.read(owner, path);
  assert(viewer === "event" && profile.meta.view === viewer && version === "published");
  assert.equal(profile.owner.handle, account.handle);
  assert.equal(profile.meta.updatedAt, account.profile_published_at);
  const restricted = partnerPart(profile);
  assert.equal(restricted.audience, "event", "同场发布版没有保留分工权限");
  checkPublicFacts(profile.facts.filter((fact) => fact.id !== restricted.id));
  const number = profile.meta.publishedNo;
  assert(Number.isInteger(number) && number > 0);
  if (external) {
    if (journal(c).sharedPublication) assert.equal(number, journal(c).sharedPublication);
    else await mark(c, "sharedPublication", number);
  } else {
    assert(number > journal(c).sharedPublication, "撤回后没有新的场内发布版");
  }
}

async function updateSharing(c, external) {
  const page = await enter(c, owner, route(c, "/me"));
  const account = await c.read(owner, "/api/me");
  assert(account.profile_published_at, "请先完成陈屿的手填发布");
  await assertMatch(c, owner, true);
  if (journal(c).sharePath) assert.equal(journal(c).sharePath, "/p/" + account.handle);
  // 发布成功后若来不及记录回执，续跑核对当前发布版，不能再提交一次。
  if (account.public_page !== external) {
    await button(page, "管理公开与分享").click();
    const settings = dialog(page, "公开与分享");
    const name = external ? "未向未登录访客开放" : "已向未登录访客开放";
    await settings.getByRole("heading", { name, exact: true }).waitFor();
    if (external)
      await shot(c, owner, "04-private", "陈屿的手填画像已发布，尚未向访客开放。", settings);
    await settings.getByRole("link", { name: "核对草稿与公开设置" }).click();
    await stage(page, "review").locator(".iv-review").waitFor();
    if (external) await restrictPartnerPart(c, page);
    await republish(c, page, external);
    await c.go(owner, route(c, "/me"));
  }
  assert(journal(c).pictures[external ? "04-open" : "04-restrict"], "缺少本人核对公开设置的记录");
  await checkPublication(c, external);
  return page;
}

async function copyLink(c, page) {
  const account = await c.read(owner, "/api/me");
  const path = account.share_path;
  assert(account.public_page && path === "/p/" + account.handle, "本人的访客链接尚未开放");
  await button(page, "复制主页链接").click();
  await button(page, "已复制").waitFor();
  // 在当前浏览器内比对，只返回核对结果，不读出无关剪贴板内容。
  const copied = await page.evaluate(
    async (address) => (await navigator.clipboard.readText()) === address,
    new URL(path, c.origin).href,
  );
  assert(copied, "实际复制的链接与本人的公开主页不一致");
  await shot(
    c,
    owner,
    "04-link",
    "陈屿复制自己的主页链接，访客只能看到公开内容。",
    button(page, "已复制"),
  );
  await mark(c, "sharePath", path);
}

async function previewImage(c, page) {
  await button(page, "保存长图").click();
  const proof = dialog(page, "分享版预览");
  await withoutContacts(proof);
  await shot(c, owner, "04-options", "陈屿去掉联系方式和主页二维码，核对后再保存长图。");
  await button(proof, "查看长图成品").click();
  await proof
    .getByRole("status")
    .filter({ hasText: "不带联系方式，不带二维码" })
    .waitFor({ timeout: 60000 });
  const image = proof.getByAltText("分享版长图成品");
  await image.evaluate((img) => img.decode());
  await shot(c, owner, "04-proof", "陈屿打开已生成的长图，核对不包含联系方式与二维码。");
  const size = await image.evaluate((img) => [img.naturalWidth, img.naturalHeight]);
  assert(size[0] === 1080 && size[1] > 0, "网页没有生成可用的分享长图");
  return { proof, size };
}

async function downloadImage(c, page) {
  const { proof, size } = await previewImage(c, page);
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 60000 }),
    button(proof, "确认保存长图").click(),
  ]);
  const path = c.file("04-profile.png");
  await download.saveAs(path);
  const bytes = await readFile(path);
  assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], size);
  await proof.waitFor({ state: "hidden" });
  const result = page.getByText(/已开始下载你核对过的长图/);
  await shot(c, owner, "04-saved", "陈屿保存了核对过的长图，下载文件已与成品尺寸核对。", result);
  await mark(c, "exported");
}

export async function exportProfile(c) {
  if (journal(c).exported) return;
  const page = await updateSharing(c, true);
  await button(page, "保存长图").waitFor();
  const open = page.locator(".mp-handle").filter({ hasText: "公开主页" });
  await shot(c, owner, "04-home", "陈屿重新打开主页，确认访客链接已经开放。", open);
  if (!journal(c).sharePath) await copyLink(c, page);
  await downloadImage(c, page);
}

async function openAnonymous(c) {
  const path = journal(c).sharePath;
  assert(path && /^\/p\/[a-z\d-]+$/.test(path), "请先从陈屿的主页复制本轮链接");
  const page = await c.go(visitor, path);
  assert(page.context() !== (await c.page(owner)).context(), "访客必须使用独立浏览器上下文");
  await page.bringToFront();
  return page;
}

async function checkContacts(c, paper, path, profile) {
  const locked = paper.locator("#contact .contact-links button[data-locked]").first();
  await locked.waitFor();
  const panel = await c.read(visitor, "/api/profiles/" + path + "/contacts");
  assert(
    panel.state === "guest" && panel.pub_no === profile.meta.publishedNo,
    "访客联系栏与发布版本不一致",
  );
  assert(
    panel.items.some((item) => item.kind === "email"),
    "联系栏缺少已设置的邮箱项",
  );
  assert(
    panel.items.every((item) => Object.keys(item).length === 1 && item.kind),
    "访客获得了未授权的联系内容",
  );
  assert(!(await paper.innerText()).includes("@example.invalid"), "好友邮箱不应对匿名访客显示");
  await shot(c, visitor, "04-locked", "未登录访客只能看到锁住的联系方式入口。", locked);
}

export async function checkGuest(c) {
  if (journal(c).guestConfirmed) return;
  assert(journal(c).exported, "请先复制链接并保存长图");
  const page = await openAnonymous(c);
  await page.getByRole("link", { name: "登录后申请认识" }).waitFor();
  const paper = page.locator(".paper-public");
  await checkPaper(paper, true, owner);
  await paper
    .locator(".profile-document strong[title]")
    .filter({ hasText: c.names[owner] })
    .waitFor();
  const path = journal(c).sharePath.slice(3);
  const { profile, viewer } = await c.read(visitor, "/api/profiles/" + path + "/page");
  assert(viewer === "anyone" && profile.meta.view === viewer, "这个窗口不是匿名访客");
  assert.equal(profile.owner.handle, path);
  assert.equal(profile.meta.publishedNo, journal(c).sharedPublication);
  checkPublicFacts(profile.facts);
  const content = JSON.stringify(profile);
  assert(!content.includes(part), "访客收到了仅同场可见的分工");
  assert(!content.includes("@example.invalid"), "访客收到了联系邮箱");
  await shot(
    c,
    visitor,
    "04-guest",
    "未登录访客打开陈屿复制的链接，能看公开介绍，看不到同场分工。",
    paper.locator(".cover-intro"),
  );
  await checkContacts(c, paper, path, profile);
  await mark(c, "guestConfirmed");
}

async function closePublicPage(c) {
  const page = await updateSharing(c, false);
  const message = page.locator(".mp-handle").filter({ hasText: "主页未对场外访客公开" });
  await message.waitFor();
  await button(page, "查看说明书").waitFor();
  assert.equal(await button(page, "复制主页链接").count(), 0);
  assert.equal(await button(page, "保存长图").count(), 0);
  assert.equal(await button(page, "分享长图").count(), 0);
  await shot(
    c,
    owner,
    "04-owner-closed",
    "陈屿仍有已发布的画像，主页已停止对场外访客公开。",
    message,
  );
}

export async function withdrawShare(c) {
  if (journal(c).withdrawn) return;
  assert(journal(c).guestConfirmed && journal(c).exported, "请先保存长图并在访客端核对链接");
  await closePublicPage(c);
  const guest = await c.page(visitor);
  const path = "/api/profiles/" + journal(c).sharePath.slice(3) + "/page";
  const [response, page] = await Promise.all([
    guest.waitForResponse(
      (r) => r.url() === new URL(path, c.origin).href && r.request().method() === "GET",
    ),
    openAnonymous(c),
  ]);
  assert.equal(response.status(), 404, "撤回后应明确返回页面不可见");
  assert.equal((await response.json()).error?.code, "not_found");
  const missing = page.getByText("暂时没有可查看的画像", { exact: true });
  await missing.waitFor();
  assert.equal(await page.locator(".profile-document").count(), 0);
  assert(!(await page.locator("body").innerText()).includes(headline));
  await shot(c, visitor, "04-expired", "同一位访客重开旧链接，已经看不到陈屿的说明书。", missing);
  await mark(c, "withdrawn");
}

export async function share(c) {
  await exportProfile(c);
  await checkGuest(c);
  await withdrawShare(c);
}
