import assert from "node:assert/strict";
import { admitted, button, click, dashboard, download, field, shot, title } from "./ui.mjs";

const place = "江畔工坊一楼 · 共享教室";
const description =
  "带一台电脑，一起解决沿江步道上的小麻烦。先去江边试走，回来组队做原型，最后演示给大家看。";

async function chooseEvent(c, form) {
  await form.locator(".ce-types").getByRole("button", { name: /^比赛/ }).click();
  const policy = form.locator(".ce-who").getByRole("button", { name: /^我来审核/ });
  await policy.click();
  assert.equal(await policy.getAttribute("aria-pressed"), "true");
  await shot(c, "host", "01-type", "第一屏选比赛，由主办方审核报名", policy);
  await click(form, "下一步");
}

async function details(c, form) {
  await field(form, "活动叫什么").fill(title);
  const manual = form.locator(".ce-more");
  if ((await manual.getAttribute("open")) === null) await manual.locator("summary").click();
  await manual.getByRole("checkbox").check();
  await field(form, "在哪里").fill(place);
  await shot(c, "host", "01-venue", "第二屏填名称和地点，发布后手动推进", manual);
  await field(form, "自己填人数").fill(String(admitted.length));
  await form.getByRole("checkbox", { name: "满了可以排候补" }).check();
  await click(form, "组队");
  const question = button(form, "为什么想来");
  if ((await question.getAttribute("aria-pressed")) !== "true") await question.click();
  await form.getByLabel(/介绍一下/).fill(description);
  await shot(
    c,
    "host",
    "01-places",
    "限五人，满员可候补。按队参赛，报名时须回答“为什么想来”",
    question,
  );
  await click(form, "看看效果");
}

async function preview(c, page) {
  const form = page.locator(".ce-flow");
  const progress = form.getByRole("progressbar", { name: "办活动的步骤" });
  const step = Number(await progress.getAttribute("aria-valuenow"));
  assert([1, 2, 3].includes(step));
  if (step === 1) await chooseEvent(c, form);
  if (step < 3) await details(c, form);
  await form.locator(".ce-cover h3").filter({ hasText: title }).waitFor({ state: "attached" });
  await form.locator(".ce-join b").filter({ hasText: "申请参加" }).waitFor();
  await shot(c, "host", "01-preview", "第三屏预览报名页，确认按钮写着“申请参加”");
}

async function saveEvent(c, event) {
  assert.equal(event.title, title);
  assert.equal(event.status, "published");
  assert(event.code);
  const home = "/e/" + event.code;
  c.state.hack = {
    id: event.id,
    code: event.code,
    home,
    invite: home,
    manage: "/organizer/" + event.id,
  };
  await c.save();
}

async function recover(c) {
  const { organized } = await c.read("host", "/api/events");
  const matches = organized.filter((e) => e.title === title && e.status === "published");
  assert(matches.length <= 1, "发现多场同名比赛，请核对本轮演练目录");
  if (matches.length) await saveEvent(c, matches[0]);
}

export async function create(c) {
  const page = await c.login("host", "/organizer/new/form");
  if (c.state.requestedHack) await recover(c);
  if (c.state.hack) {
    // 完成页只能看到一次。恢复时从真实后台确认同一场已经发布，图注须说清来源。
    const host = await dashboard(c, "invite");
    const link = host
      .locator("#event-invite")
      .getByText(new URL(c.state.hack.home, c.origin).href, { exact: true });
    await shot(c, "host", "01-published", "中断后重开已发布活动的后台，核对报名地址", link);
    return;
  }
  await preview(c, page);
  c.state.requestedHack = true;
  await c.save();
  await click(page.locator(".ce-foot"), "发布");
  const published = page.getByRole("heading", { name: "发布好了" });
  await published.waitFor({ timeout: 60_000 });
  const manage = await page.getByRole("link", { name: "进后台" }).getAttribute("href");
  const event = await c.read("host", "/api/events/" + manage.split("/").at(-1));
  assert.equal(event.join_policy, "approval");
  assert.equal(event.info.competition_entry, "team");
  assert.equal(event.info.capacity, admitted.length);
  assert(event.info.waitlist_enabled && event.info.untimed);
  await saveEvent(c, { ...event, title: event.info.title });
  await shot(c, "host", "01-published", "发布完成，页面给出邀请海报和可复制的群消息", published);
}

async function copy(c, page, invite) {
  await page.bringToFront();
  await click(page, "复制链接");
  await button(page, "已复制").waitFor();
  const copied = await page.evaluate(
    async (expected) => (await navigator.clipboard.readText()) === expected,
    invite,
  );
  assert(copied, "复制的邀请链接未指向刚发布的活动");
  await shot(c, "host", "01-link", "主办方复制邀请链接，和这场比赛的邀请地址一致");
}

export async function issuePoster(c) {
  const page = await dashboard(c, "invite");
  const { home } = c.state.hack;
  const expected = new URL(home, c.origin).href;
  const invite = page.locator("#event-invite");
  await invite.getByText(expected, { exact: true }).waitFor();
  await copy(c, page, expected);
  await click(page, "海报与二维码");
  const dialog = page.getByRole("dialog", { name: "活动海报" });
  await dialog.getByRole("img", { name: title + "的海报" }).waitFor();
  await shot(c, "host", "01-poster", "从后台打开可转发的报名海报，下载原图");
  const path = await download(
    c,
    dialog.getByRole("link", { name: "下载图片" }),
    "01-invitation.png",
  );
  const scanned = await c.scan(path);
  assert.equal(scanned, expected, "海报码和邀请链接不一致");
  c.state.hack.invite = scanned;
  await click(dialog, "关闭");
}
