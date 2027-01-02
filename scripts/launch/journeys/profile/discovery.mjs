import assert from "node:assert/strict";
import { assertMatch, button, center, dialog, enter, journal, mark, shot } from "./common.mjs";
import { turn } from "./conversation.mjs";
import { checkPaper } from "./publication.mjs";

const topCard = (page) => page.locator(".jd-face .jd-summary:enabled");
const cardFor = (page, name) => button(page, "看" + name + "的完整画像");
const askId = "05-assistant";

async function findEntry(page) {
  await button(page.locator(".mh-tabs"), "找人").click();
  await page.waitForURL((url) => url.pathname === "/discover");
  if (new URL(page.url()).searchParams.get("via") === "team") {
    await page.getByRole("link", { name: "查看本场发现" }).click();
  }
}

// 和网页共用同一次推荐。额外读取一批会改变下一次见到的人选。
async function cards(c, role, landing) {
  const page = landing ?? (await enter(c, role));
  const path = "/api/match/events/" + c.state.hack.id + "/discover";
  const url = new URL(path, c.origin).href;
  const [response] = await Promise.all([
    page.waitForResponse(
      async (res) =>
        res.ok() &&
        res.request().method() === "GET" &&
        res.url() === url &&
        !(await res.finished()),
    ),
    findEntry(page),
  ]);
  const feed = await response.json();
  assert(feed.event_id === c.state.hack.id && !feed.paused && !feed.ended, "推荐场次或状态不符");
  const people = feed.items.filter((row) => row.kind === "person").map((row) => row.person);
  assert(people.length, "本场未返回可对照的参加者");
  await page.locator(".jd-yes:enabled").waitFor();
  return { page, people };
}

export async function slide(page, direction, during) {
  const card = topCard(page);
  await center(card);
  const bounds = await card.boundingBox();
  assert(bounds, "找不到滑卡区域");
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  try {
    await page.mouse.move(x + direction * 115, y, { steps: 9 });
    await page.locator(".jd-face[data-moving]").waitFor();
    if (during) await during();
  } finally {
    await page.mouse.up();
  }
}

async function reach(c, role, { page, people }) {
  const target = people.find((p) => p.display_name === c.names.maker);
  assert(target, c.names[role] + "这批卡片里没有林禾");
  for (let index = 0; index < people.length; index++) {
    await page.locator(".jd-yes:enabled").waitFor();
    if (await cardFor(page, c.names.maker).isVisible()) return { page, target };
    const name = await topCard(page).getAttribute("aria-label");
    await slide(page, -1);
    await button(page, name).waitFor({ state: "hidden" });
  }
  throw new Error("推荐有林禾，页面没有展示她的卡片");
}

export async function findMaker(c, role, landing) {
  return reach(c, role, await cards(c, role, landing));
}

export async function inspectMaker(c, role, trigger, id, caption) {
  const page = await c.page(role);
  if (trigger) await trigger.click();
  const detail = dialog(page, c.names.maker + "的完整画像");
  await checkPaper(detail, false);
  await button(detail.locator(".jj-contact-bar"), "想认识").waitFor();
  const locked = detail.locator(".contact-links button[data-locked]").first();
  await locked.waitFor();
  assert(
    !(await detail.innerText()).includes("harbor-maker@example.invalid"),
    "尚未同意就展示邮箱",
  );
  await shot(c, role, id, caption, detail.locator(".cover-intro"));
  await shot(c, role, id + "-locked", "林禾未同意申请前，联系方式只提示同意后可看。", locked);
  await button(detail, "关闭").click();
  await detail.waitFor({ state: "hidden" });
}

export async function swipeToMaker(c) {
  if (journal(c).swiped) return;
  const { page } = await findMaker(c, "partner");
  const card = cardFor(page, c.names.maker);
  await shot(c, "partner", "05-card", "陈屿在同场推荐里看到了林禾。", card);
  await slide(page, -1, () => shot(c, "partner", "05-swipe", "陈屿左滑林禾的卡片，看到跳过提示。"));
  await button(page, "撤回上一张").click();
  await card.waitFor();
  await inspectMaker(
    c,
    "partner",
    card,
    "05-card-detail",
    "陈屿撤回上一次左滑，点开林禾的完整画像。",
  );
  await mark(c, "swiped");
}

async function ask(c, byName, id) {
  const page = await enter(c, "partner");
  await page.locator(".mh-find").filter({ hasText: "活动助手" }).click();
  const planet = page.locator('.find-planet[data-ready="true"]');
  const text = byName
    ? "我刚才滑卡看到了林禾，想和她聊聊桥西坡道的语音路标。能帮我找到她的个人说明书吗？"
    : "我会做手机地图，想找一位做过无障碍步行导航和街头访谈、能用 Figma 画转角提示原型的搭档。本场有谁合适？";
  await planet.getByLabel("输入框", { exact: true }).fill(text);
  await shot(
    c,
    "partner",
    byName ? id + "-question" : "05-question",
    byName ? "陈屿另开对话，按刚才滑卡看到的名字找林禾。" : "陈屿在活动助手里写下想找的搭档。",
  );
  return turn(c, {
    role: "partner",
    id,
    text,
    submit: button(planet, "发送"),
    caption: "陈屿看到活动助手对找搭档问题的回答。",
  });
}

async function openedDirectly(c, page, id) {
  const panel = page.locator(".jj-event-profile");
  if (!(await panel.count())) return false;
  await panel.getByText("正在核对本场画像…").waitFor({ state: "hidden" });
  if (!(await dialog(page, c.names.maker + "的完整画像").isVisible())) {
    await shot(c, "partner", id + "-other", "助手打开的页面没有显示林禾的完整画像。");
    return false;
  }
  await inspectMaker(
    c,
    "partner",
    null,
    id + "-detail",
    "助手直接打开林禾的完整画像，陈屿核对同场分工。",
  );
  return true;
}

export async function askForMaker(c, byName = false, recheck = false) {
  const key = recheck ? "openedProfile" : byName ? "assistantLookup" : "assistantResult";
  const id = recheck ? "05-opened" : byName ? "05-named" : askId;
  if (recheck)
    assert(
      byName && journal(c).assistantLookup === "missing" && journal(c).calls["05-named"] === "done",
    );
  if (journal(c)[key]) return;
  assert(c.ai === true, "向活动助手提问须由主代理控费运行");
  if (byName) assert(journal(c).swiped && journal(c).assistantResult === "missing");
  assert(!journal(c).calls[id], "已发出过找人问题，须先核对本次原话，不能自动重问");
  const { failed, answer } = await ask(c, byName, id);
  if (failed) return mark(c, key, "failed");
  const page = await c.page("partner");
  if (await openedDirectly(c, page, id)) return mark(c, key, "opened");
  const card = page
    .locator(".tp-chat:visible .pp-open-profile")
    .filter({ hasText: c.names.maker })
    .first();
  if (!(await card.count())) {
    await c.issue({
      ...answer,
      note: byName
        ? "陈屿报出林禾的名字后仍未得到她的可打开卡片。"
        : "陈屿能刷到林禾，但助手按需求找人没有给出她的可打开卡片。",
    });
    return mark(c, key, "missing");
  }
  await shot(c, "partner", id + "-card", "助手给陈屿列出林禾的卡片。", card);
  await inspectMaker(c, "partner", card, id + "-detail", "陈屿从助手的人选打开林禾的完整画像。");
  await mark(c, key, "found");
}

// 名单开放时，再用同一位读者在星球上核对整组名字，不发送新问题。
async function checkPlanet(c, before) {
  const page = await enter(c, "visitor");
  await page.locator(".mh-find").filter({ hasText: "活动助手" }).click();
  const planet = page.locator('.find-planet[data-ready="true"]');
  const note = planet.locator(".find-caption");
  await note.waitFor();
  if ((await note.innerText()).includes("未向你开放本场名单")) {
    assert(!journal(c).planetSeen, "关闭推荐后核对名单时，活动权限发生变化");
    return;
  }
  await planet.locator(".find-star").first().waitFor();
  const names = await planet.locator(".find-star").allTextContents();
  assert(names.includes(c.names.partner) || names.includes(c.names.later), "星球上没有对照成员");
  assert.equal(names.includes(c.names.maker), before, "星球和本人推荐设置不符");
  const focus = before ? c.names.maker : names[0];
  await page.keyboard.press("Escape");
  await button(planet, "查看" + focus + "的主页").focus();
  const caption = before
    ? "周望打开星球，名单里有林禾。"
    : "周望重新打开星球，其他人仍在，林禾已不在名单里。";
  await shot(c, "visitor", before ? "05-planet-before" : "05-planet-after", caption);
  if (before) await mark(c, "planetSeen");
}

// 好友和申请双方本来就不再显示，用没有发过申请的周望做前后对照。
async function observe(c, before) {
  await checkPlanet(c, before);
  const feed = await cards(c, "visitor");
  const { people, page } = feed;
  const names = people.map((p) => p.display_name);
  const controls = before ? ["partner", "later"] : journal(c).controlRoles;
  const visible = controls.filter((role) => names.includes(c.names[role]));
  assert(visible.length, "未返回可用来前后对照的同一名成员");
  if (before) {
    await reach(c, "visitor", feed);
    await shot(c, "visitor", "05-still-visible", "未发过好友申请的周望能刷到林禾。", topCard(page));
    await mark(c, "controlRoles", visible);
    return mark(c, "seenBeforeClose");
  }
  assert(!names.includes(c.names.maker), "林禾关闭推荐后仍出现在周望的推荐中");
  await shot(
    c,
    "visitor",
    "05-hidden",
    "周望重新进入找人，仍有同场成员，这批推荐中已没有林禾。",
    topCard(page),
  );
  await mark(c, "seenAfterClose");
}

export async function stop(c) {
  if (journal(c).seenAfterClose) return;
  if (!journal(c).seenBeforeClose) await observe(c, true);
  const page = await enter(c, "maker");
  await findEntry(page);
  await button(page, "筛选、设置和想认识我的人").click();
  const panel = dialog(page, "筛选和设置");
  const setting = button(panel, "允许推荐我");
  await setting.waitFor();
  if ((await setting.getAttribute("aria-pressed")) === "true") {
    await shot(c, "maker", "05-on", "林禾看到当前允许别人刷到自己。", setting);
    await setting.click();
  }
  await panel.getByRole("button", { name: "允许推荐我", pressed: false }).waitFor();
  await assertMatch(c, "maker", false);
  await shot(c, "maker", "05-off", "林禾关闭允许推荐，仍能自己找人。", setting);
  await observe(c, false);
}
