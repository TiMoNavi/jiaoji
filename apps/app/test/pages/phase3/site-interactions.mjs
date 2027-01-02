import assert from "node:assert/strict";
import {
  active,
  button,
  defaultPortrait,
  record,
  sceneRecord,
  sceneSelector,
} from "./site-layout.mjs";

const popup = '[role="dialog"]';

export async function keyScene(page, from, key, to) {
  const current = await active(page, from);
  await current.focus();
  await page.keyboard.press(key);
  const next = await active(page, to);
  await page.locator(sceneSelector(to) + ":focus").waitFor();
  return next;
}

async function dismiss(page) {
  await page.keyboard.press("Escape");
  await page.locator(popup).waitFor({ state: "hidden" });
}

export async function peopleSample(context) {
  const { page, viewport } = context;
  const people = await active(page, "people");
  await page.locator(sceneSelector("people") + ":focus").waitFor();
  const cards = people.getByRole("button", { name: /认识一下/ });
  assert.equal(await cards.count(), 6, "暂停后应能逐一访问六位示例伙伴");
  assert.equal(await people.locator(".people-person-card img").count(), 0);
  await sceneRecord(context, "people", "同场伙伴 · 虚构人物与职责");
  const last = cards.last();
  await last.scrollIntoViewIfNeeded();
  if (viewport.width === 390) {
    await record(
      context,
      "people-last",
      "暂停后滚动到最后一位虚构伙伴",
      sceneSelector("people"),
      true,
    );
    await last.tap();
  } else await last.press("Enter");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("heading", { name: /认识 宋一舟/ }).waitFor();
  await defaultPortrait(dialog);
  await button(dialog, "对这位队友感兴趣").click();
  await dialog.getByText(/未发送好友申请/).waitFor();
  await record(context, "people-dialog", "伙伴资料与兴趣标记 · 演示样例", popup);
  await dismiss(page);
  await people.locator('a[href="#profile"]').click();
  await active(page, "profile");
}

async function chooseSource(page, label, heading) {
  const target = button(page, "查看" + label + "示例画像");
  await target.click();
  assert.equal(await target.getAttribute("aria-pressed"), "true");
  await page.locator("#profile .profile-preview h3").filter({ hasText: heading }).first().waitFor();
  assert.equal(await page.locator('#profile .profile-source[aria-pressed="true"]').count(), 1);
}

export async function profileSample(context) {
  const { page } = context;
  const profile = await active(page, "profile");
  await profile
    .getByText(/演示样例/)
    .first()
    .waitFor();
  await chooseSource(page, "个人简历", "把复杂问题讲清楚的人");
  await sceneRecord(context, "profile", "资料选择与个人主页 · 预设演示样例，未调用模型");
  await button(profile, "预览并确认").click();
  const dialog = page.getByRole("dialog");
  const visibility = dialog.getByLabel("这段介绍给谁看");
  await visibility.selectOption("owner");
  await button(dialog, "确认这段介绍（演示）").click();
  await dialog.getByText(/没有保存或公开任何资料/).waitFor();
  assert.equal(await visibility.inputValue(), "owner");
  assert(await button(dialog, "已确认这段示例介绍").isDisabled());
  await record(context, "profile-dialog", "可见范围和本人确认 · 本地演示样例", popup);
  await dismiss(page);
  await chooseSource(page, "作品网站", "在细节里认真表达的人");
  await profile.getByText("待你确认 · 演示", { exact: true }).waitFor();
  await chooseSource(page, "GitHub", "把想法写成代码的人");
}

async function switchPerson(page, card, key, name) {
  await page.keyboard.press(key);
  await card.getByRole("heading", { name, exact: true }).waitFor();
  assert(
    await card.evaluate((element) => element === document.activeElement),
    "换卡不应丢失方向键焦点",
  );
  await defaultPortrait(card);
}

export async function recommendationSample(context) {
  const { page } = context;
  const stage = await keyScene(page, "profile", "PageDown", "recommendations");
  await stage.getByText(/同场推荐 · 演示样例/).waitFor();
  assert(await button(stage, "全站动效已暂停，可手动浏览推荐人选").isDisabled());
  const card = stage.locator('.recommendation-deck [role="group"][tabindex="0"]');
  await card.getByRole("heading", { name: "林小满", exact: true }).waitFor();
  await defaultPortrait(card);
  await card.focus();
  await switchPerson(page, card, "ArrowRight", "许知夏");
  await switchPerson(page, card, "ArrowRight", "唐可");
  await switchPerson(page, card, "ArrowLeft", "许知夏");
  await button(stage, "感兴趣").click();
  assert.equal(await button(stage, "已标记兴趣").getAttribute("aria-pressed"), "true");
  await stage.getByText(/未发送好友申请/).waitFor();
  await stage.getByText("推荐理由 · 演示样例", { exact: true }).waitFor();
  await sceneRecord(context, "recommendations", "人物卡与互补理由 · 预设演示样例，未调用模型");
  await button(stage, "下一位队友").click();
  await card.getByRole("heading", { name: "唐可", exact: true }).waitFor();
  assert.equal(await button(stage, "感兴趣").getAttribute("aria-pressed"), "false");
  await button(stage, "上一位队友").click();
  await button(stage, "已标记兴趣").waitFor();
}

async function switchRoom(context, stage, id, title) {
  if (context.viewport.width === 390) await button(stage, "返回演示会话列表").tap();
  await stage.locator('button[data-room-id="' + id + '"]').click();
  await stage.getByRole("heading", { name: title, exact: true }).waitFor();
  const log = stage.getByRole("log");
  assert(!(await log.innerText()).match(/项目 AI|示例回复|@AI/));
}

export async function discussionSample(context) {
  const { page } = context;
  const stage = await keyScene(page, "recommendations", "PageDown", "community");
  assert(await button(stage, "页面动画已暂停").isDisabled());
  await stage.getByText("4 位伙伴 · 演示样例", { exact: true }).waitFor();
  assert.equal(await stage.locator("img,.community-ai-avatar,.community-ai-bubble").count(), 0);
  assert.equal(await stage.locator('.community-composer a[href="/go"]').count(), 1);
  await switchRoom(context, stage, "garden", "开源小花园");
  await switchRoom(context, stage, "city", "城市漫游计划");
  const input = stage.getByLabel("输入演示消息");
  const line = "我可以试走老街这条路线。";
  await input.fill(line);
  await button(stage, "发送演示消息").click();
  await stage.getByRole("log").getByText(line, { exact: true }).waitFor();
  await stage.getByText(/未发送到服务器/).waitFor();
  assert.equal(await input.inputValue(), "");
  await button(stage, "体验加入活动").click();
  await stage.getByText(/没有创建真实成员关系/).waitFor();
  await sceneRecord(context, "community", "活动现场 · 虚构伙伴讨论与本地报名演示");
  await button(stage, "已体验加入 · 点击重置").click();
  await button(stage, "体验加入活动").waitFor();
  await button(stage, "重置当前聊天演示").click();
  await stage.getByRole("log").getByText(line, { exact: true }).waitFor({ state: "hidden" });
}

async function selectInvitation(footer, index, touch) {
  const choice = footer.locator(".invitation-person").nth(index);
  await choice.scrollIntoViewIfNeeded();
  if (touch) await choice.tap();
  else await choice.press("Enter");
  const name = await choice.locator("strong").innerText();
  await footer.locator(".invitation-quote").getByText(name, { exact: true }).first().waitFor();
  assert.equal(await choice.getAttribute("aria-pressed"), "true");
  assert.equal(await footer.locator('.invitation-person[aria-pressed="true"]').count(), 1);
}

export async function footerSample(context) {
  const { page, viewport } = context;
  const footer = await keyScene(page, "community", "End", "invitation");
  assert.equal(await footer.locator(".invitation-person").count(), 6);
  assert.equal(await footer.locator(".invitation-person img").count(), 0);
  for (const path of ["/organizer/new", "/go"])
    await footer.locator('a[href="' + path + '"]').waitFor();
  await sceneRecord(context, "invitation", "页尾 · 入口与虚构伙伴邀请");
  await selectInvitation(footer, 5, viewport.width === 390);
  if (viewport.width === 390)
    await record(
      context,
      "invitation-last",
      "页尾横向滚动和触屏选择",
      sceneSelector("invitation"),
      true,
    );
  await selectInvitation(footer, 2, false);
  await footer.locator('a[href="#top"]').click();
  await active(page, "top");
  await keyScene(page, "top", "End", "invitation");
  await keyScene(page, "invitation", "Home", "top");
}
