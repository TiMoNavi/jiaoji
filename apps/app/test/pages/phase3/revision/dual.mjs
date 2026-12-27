import { check } from "../../invitation-live-api.mjs";
import { click, exclude, findUrl, fits, label, until, visit } from "./sandbox.mjs";
import { pairRoom, send } from "./event.mjs";

const menu = (page) => page.getByRole("dialog", { name: "筛选和设置" });
const face = (page) => page.locator(".jd-summary:visible").first();
const pending = (page) => page.locator(".jr-pending");
const requests = (person, event) => send(person, "/api/contacts/requests?event_id=" + event.id);
const see = (person, other) => send(person, "/api/contacts/inbox?peer_id=" + other.id);

async function open({ page }, event) {
  await page.bringToFront();
  await visit(page, findUrl(event.id));
  await face(page).waitFor();
  const coach = page.getByRole("button", { name: "开始看", exact: true });
  if (await coach.isVisible()) await coach.click();
  await fits(page);
}

export async function dragAcross(page, x, y, delta) {
  const touch = await page.context().newCDPSession(page);
  const fire = (type, points) =>
    touch.send("Input.dispatchTouchEvent", { type, touchPoints: points });
  try {
    await fire("touchStart", [{ x, y }]);
    for (let index = 1; index <= 9; index++) {
      await fire("touchMove", [{ x: x + (delta * index) / 9, y }]);
      await page.waitForTimeout(20);
    }
    await fire("touchEnd", []);
  } finally {
    await touch.detach();
  }
}

export async function swipe(page, sign) {
  const node = face(page);
  await page.locator(".jd-yes:enabled").waitFor();
  await node.scrollIntoViewIfNeeded();
  const box = await node.boundingBox();
  check(box?.width > 200, "人物卡片宽度不够");
  const { width, height } = page.viewportSize();
  const x = Math.min(box.x + box.width / 2, width / 2 + 45);
  const y = Math.min(box.y + box.height / 2, height - 180);
  const span = Math.min(165, box.width * 0.43);
  if (width === 390) return dragAcross(page, x, y, span * sign);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + span * sign, y, { steps: 12 });
  await page.mouse.up();
}

async function draw(person, event, other, privateMarker) {
  const { page } = person;
  await open(person, event);
  const photo = face(page).locator('.jd-photo img[src^="/api/avatars/"]');
  await photo.evaluate((node) => node.decode());
  check((await photo.getAttribute("src"))?.includes("/api/avatars/"), "自选头像未随授权画像展示");
  const view = await face(page).innerText();
  check(view.includes(other.name), "刷卡页没有显示本场候选");
  exclude(view, person.contact, other.contact, privateMarker);
  const feed = await send(person, "/api/match/events/" + event.id + "/discover");
  exclude(feed, person.contact, other.contact, privateMarker);
  check(feed.items.filter((row) => row.kind === "person").length === 1, "人物范围没有限制在本场");
  await face(page).click();
  await page.getByRole("dialog", { name: other.name + "的画像" }).waitFor();
  await click(page, "回到刷卡片");
}

async function undo(a, b, event) {
  const { page } = a;
  let attempts = 0;
  const count = (req) => {
    if (req.method() === "POST" && new URL(req.url()).pathname === "/api/contacts/requests")
      attempts++;
  };
  page.on("request", count);
  try {
    await swipe(page, -1);
    await click(page, "撤回上一张");
    await face(page).waitFor();
    await swipe(page, 1);
    await click(pending(page), "撤回");
    await face(page).waitFor();
    await page.waitForTimeout(4300);
    check(attempts === 0, "撤回后仍有申请发给服务器");
    check(!(await requests(b, event)).incoming.length, "未发送的请求出现在对方收件箱");
  } finally {
    page.off("request", count);
  }
}

async function dispatch(a, b, event) {
  const now = Date.now();
  await swipe(a.page, 1);
  await pending(a.page).waitFor();
  check(!(await requests(b, event)).incoming.length, "尚未过撤销期就送达");
  const result = await until(
    () => requests(b, event),
    (r) => r.incoming.length === 1,
    "右滑未送达",
  );
  check(Date.now() - now >= 3900, "撤销窗口提前关闭");
  exclude(result, a.contact, b.contact);
  const incoming = result.incoming[0];
  check(incoming.requesterId === a.id && incoming.event_id === event.id, "送达了错误的申请人");
  return incoming.id;
}

async function drawer(person, event, tab) {
  const { page } = person;
  await page.bringToFront();
  // 已经发出请求的人会从本批移除，此时只有侧栏，不能等待下一张卡片出现。
  await visit(page, findUrl(event.id));
  await click(page, "筛选、设置和想认识我的人");
  const panel = menu(page);
  await panel.getByRole("button", { name: tab }).click();
  const row = panel.locator(".mail-compact[data-pending]").first();
  await row.waitFor();
  await fits(page);
  return row;
}

async function deferThenRetract(a, b, event, capture) {
  const id = await dispatch(a, b, event);
  const incoming = await drawer(b, event, /想认识我的/);
  await click(incoming, "看看");
  await label(incoming, "为什么是 TA").waitFor();
  exclude(await incoming.innerText(), a.contact, b.contact);
  await capture?.(b.page, "received");
  await click(incoming, "先放着，TA 不会收到提醒");
  await label(incoming, "已先放着").waitFor();
  const result = label(incoming, "已暂放，TA 不会收到提醒");
  await result.waitFor();
  check(
    await result.evaluate((node) => {
      const { top, left, width, height } = node.getBoundingClientRect();
      return [1, height / 2, height - 1].every((offset) =>
        node.contains(document.elementFromPoint(left + width / 2, top + offset)),
      );
    }),
    "暂放提示不在屏幕内",
  );
  await capture?.(b.page, "deferred");
  check((await requests(a, event)).outgoing[0]?.id === id, "暂放被误算为完成");
  const outgoing = await drawer(a, event, /我想认识的/);
  await click(outgoing, "撤回");
  await capture?.(a.page, "withdraw");
  await click(outgoing, "确认撤回");
  await until(
    () => requests(b, event),
    (r) => r.incoming.length === 0,
    "发出后撤回，对方未消失",
  );
  await until(
    () => requests(a, event),
    (r) => r.outgoing.length === 0,
    "撤回后自己仍能看到",
  );
  await open(a, event);
}

async function assertContact(person, other, event) {
  const { page } = person;
  const entry = await see(person, other);
  check(
    entry.contacts.some(
      (row) => row.user_id === other.id && row.channels.some((c) => c.value === other.contact),
    ),
    "交换后缺少经对方授权的联系方式",
  );
  await open(person, event);
  await face(page).click();
  const reveal = page.getByRole("button", { name: /已交换.*查看联系方式/ });
  await reveal.waitFor();
  exclude(await page.locator("body").innerText(), other.contact);
  await reveal.click();
  await page.getByText(other.contact, { exact: false }).first().waitFor();
}

async function consent(a, b, event) {
  await dispatch(a, b, event);
  await open(b, event);
  await label(b.page, "TA 想认识你").first().waitFor();
  await swipe(b.page, 1);
  const panel = b.page.getByRole("dialog", { name: /都想认识对方/ });
  await panel.waitFor();
  exclude(await see(a, b), b.contact);
  exclude(await see(b, a), a.contact);
  await click(panel, "先不交换，接着看");
  check((await requests(b, event)).incoming.length === 1, "取消确认后仍发生交换");
  // 关掉确认框后，卡片会先重读本场授权。未核对完时不能靠方向键发请求。
  await panel.waitFor({ state: "hidden" });
  await b.page.locator(".jd-yes:enabled").waitFor();
  await label(b.page, "TA 想认识你").first().waitFor();
  await b.page.keyboard.press("ArrowRight");
  await click(panel, "同意，交换联系方式");
  await until(
    () => requests(b, event),
    (r) => r.incoming.length === 0,
    "确认后仍然待处理",
  );
  await assertContact(a, b, event);
  await assertContact(b, a, event);
}

export async function captureDrawer(host, seeker, guest, capture) {
  const event = await pairRoom(host, seeker, guest);
  await open(seeker, event);
  await deferThenRetract(seeker, guest, event, capture);
}

export async function acceptInDrawer(host, seeker, guest) {
  const event = await pairRoom(host, seeker, guest);
  await open(seeker, event);
  const id = await dispatch(seeker, guest, event);
  const incoming = await drawer(guest, event, /想认识我的/);
  await click(incoming, "看看");
  const reason = label(incoming, "为什么是 TA");
  await reason.waitFor();
  const visible = await reason.evaluate((node) => {
    const { left, top, width, height } = node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  });
  check(visible, "展开来信后推荐理由仍在屏幕外");
  await click(incoming, "同意，交换联系方式");
  exclude(await incoming.innerText(), seeker.contact);
  exclude(await see(seeker, guest), guest.contact);
  exclude(await see(guest, seeker), seeker.contact);
  check((await requests(guest, event)).incoming[0]?.id === id, "首次点同意时就关闭了请求");
  await click(incoming, "确认同意并交换");
  await until(
    () => requests(guest, event),
    (r) => r.incoming.length === 0,
    "收件侧栏同意后仍然待处理",
  );
  await assertContact(seeker, guest, event);
  await assertContact(guest, seeker, event);
}

export async function dual(host, person, helper, marker, progress) {
  const event = await pairRoom(host, person, helper);
  progress("互补卡片与同场详情");
  await draw(person, event, helper, marker);
  progress("左右滑撤回，未通知对方");
  await undo(person, helper, event);
  progress("送达、从来件查看理由、先放着、从发件侧栏撤回");
  await deferThenRetract(person, helper, event);
  progress("对方先发，右滑需再次确认，取消后再同意，两边各自查看");
  await consent(person, helper, event);
}
