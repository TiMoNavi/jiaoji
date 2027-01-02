import assert from "node:assert/strict";
import { button, capture, guide, home, observation, text } from "./shared.mjs";

async function unpublished(c, event) {
  const page = await c.login("maker", event.home);
  await guide(page, event).waitFor();
  const prior = await home(c, "maker", event);
  assert.equal(prior.recommend.state, "locked");
  assert.ok(["empty", "draft"].includes(prior.profile.state));
  const find = button(page.locator(".mh-tabs"), "找人");
  await capture(c, "maker", "08-before-find", "画像还没发布，从活动主页点找人", find);
  await find.click();
  await page.waitForURL(
    (url) => url.searchParams.get("event") === event.id && url.pathname !== "/e/" + event.code,
  );
  const destination = new URL(page.url());
  if (destination.pathname === "/chat") {
    assert.equal(destination.searchParams.get("from"), "find");
    const welcome = page.locator(".iv-welcome");
    await capture(c, "maker", "08-interview", "点找人后进入制作画像页面，没有开始访谈", welcome);
    await button(welcome, "以后再说").click();
    await guide(page, event).waitFor();
    await c.go("maker", "/discover?event=" + event.id + "&via=discover");
  }
  const locked = text(page, "先发布画像，再用推荐");
  const more = page.getByRole("link", { name: /去完善画像|继续做画像/u });
  const back = page.getByRole("link", { name: "先回活动，照常参加" });
  await more.waitFor();
  await back.waitFor();
  await capture(c, "maker", "08-locked", "直接打开本场推荐，页面解释发布条件，并能回活动", locked);
  await observation(
    c,
    "08-locked",
    await locked.innerText(),
    [await more.innerText(), await back.innerText()].join("，"),
  );
  await back.click();
  await guide(page, event).waitFor();
  assert.equal((await home(c, "maker", event)).recommend.state, "locked");
  return page;
}

async function offline(c, page, event) {
  const path = "/api/events/" + event.id + "/notifications";
  const matches = (request) =>
    new URL(request.url()).pathname === path && request.method() === "GET";
  const panel = page.locator(".mh-news-center");
  const message = panel.getByRole("alert");
  const retry = button(message, "重试");
  const context = page.context();
  try {
    await context.setOffline(true);
    const [failure] = await Promise.all([
      page.waitForEvent("requestfailed", { predicate: matches, timeout: 18000 }),
      button(page, "全部通知").click(),
    ]);
    assert.ok(failure.failure());
    await retry.waitFor();
    await capture(c, "maker", "08-offline", "断网打开全部通知，页面报告失败并提供重试", message);
    await observation(c, "08-offline", await message.innerText(), await retry.innerText());
  } finally {
    await context.setOffline(false);
  }
  const [result] = await Promise.all([
    page.waitForResponse((response) => matches(response.request()) && response.ok()),
    retry.click(),
  ]);
  assert.ok((await result.json()).items.length > 0, "恢复联网后没有取回主场通知");
  const notice = panel.locator(".mh-news-item").first();
  await capture(c, "maker", "08-online", "恢复网络后点重试，原来的通知重新显示", notice);
}

export async function accessErrors(c) {
  const event = c.state.hack;
  assert.ok(event?.id, "需要先签到进场，在发布画像前运行");
  const page = await unpublished(c, event);
  await offline(c, page, event);
}
