/** 截图只放两位虚构参与者的示意邮箱、本站卡通头像和本次生成的棋格。 */
import { isDeepStrictEqual } from "node:util";
import { check, site } from "../../invitation-live-api.mjs";
import { ready, shot } from "../capture.mjs";
import { exclude, fits } from "../revision/sandbox.mjs";
import { send } from "../revision/event.mjs";

export function contactPath(peer, event, byHandle = false) {
  const key = event && !byHandle ? "by-id/" + peer.id : encodeURIComponent(peer.handle);
  return "/api/profiles/" + key + "/contacts" + (event ? "?event_id=" + event.id : "");
}

// 来件先按授权主页和场次读取，推荐则必须以本场对象为准。核对浏览器真正收到的面板。
export async function observePanel(reader, owner, event, state, navigate) {
  const path = contactPath(owner, event, state === "incoming");
  const [response] = await Promise.all([
    reader.page.waitForResponse(
      (res) => res.url() === site + path && res.request().method() === "GET" && res.ok(),
    ),
    navigate(),
  ]);
  const panel = await response.json();
  check(
    panel.state === state && panel.viewer_id === reader.id && panel.peer_id === owner.id,
    "浏览器未按入口读取当前关系和本人授权",
  );
  if (event) check(panel.event_id === event.id, "浏览器打开了其他场次的联系栏");
  hidden(panel, owner);
  check(
    panel.items.every((item) => Object.keys(item).join("") === "kind"),
    "浏览器在同意前已获得额外字段",
  );
}

export function section(page) {
  return page.locator(".profile-paper[data-live-contact] #contact");
}
export const bar = (page) => page.locator(".jj-contact-bar");
export const prompt = (page, name) => page.getByRole("dialog", { name, exact: true });

function hidden(text, owner) {
  exclude(
    text,
    owner.contact,
    encodeURIComponent(owner.contact),
    "/contacts/images/",
    "ticket=",
    ...owner.codes.map(({ bytes }) => bytes.toString("base64")),
  );
}

async function delivered(response, peer) {
  const url = new URL(response.url());
  if (url.origin !== site || !url.pathname.startsWith("/api/") || !response.ok()) return;
  if (!response.headers()["content-type"]?.includes("json")) return;
  let text;
  try {
    text = await response.text();
  } catch (error) {
    // 切换标签页和关闭申请会主动取消尚未收完的请求。
    if (response.request().failure()) return;
    throw error;
  }
  hidden(text, peer);
  check(!/"ticket"\s*:/u.test(text), "同意前接口下发了临时凭据");
}

export function beforeApproval(page, peer) {
  let leaked = false;
  const inspect = (request) => {
    const url = request.url();
    if (
      url.includes("/contacts/images/") ||
      url.includes(peer.contact) ||
      url.includes(encodeURIComponent(peer.contact))
    )
      leaked = true;
  };
  const pending = new Set();
  const response = (res) => {
    const checked = delivered(res, peer).catch(() => {
      leaked = true;
    });
    pending.add(checked);
    checked.finally(() => pending.delete(checked));
  };
  page.on("request", inspect);
  page.on("response", response);
  return async () => {
    page.off("request", inspect);
    page.off("response", response);
    await Promise.all(pending);
    check(!leaked, "同意前接口或图片请求未通过隐私核对");
  };
}

export async function rawSource(response, owner) {
  check(response?.ok() && response.request().resourceType() === "document", "没有打开个人主页");
  hidden(await response.text(), owner);
}

export async function locked(viewer, owner, state, event) {
  const { page } = viewer;
  const panel = await send(viewer, contactPath(owner, event, state === "incoming"));
  check(panel.state === state && panel.pub_no === owner.version, "读者身份或发布版不符");
  if (state === "guest")
    check(!panel.viewer_id && !panel.peer_id && !panel.event_id, "匿名读者获得了账号或场次");
  else check(panel.viewer_id === viewer.id, "联系栏账号不符");
  if (event)
    check(panel.event_id === event.id && panel.peer_id === owner.id, "联系栏的活动或对象不符");
  const kinds = panel.items.map(({ kind }) => kind).sort();
  const expected = [
    ...owner.codes.filter((row) => row.shared).map(({ kind }) => kind),
    "email",
  ].sort();
  check(isDeepStrictEqual(kinds, expected), "本人可见的项目不应出现在其他人的联系栏");
  check(
    panel.items.every((item) => Object.keys(item).join("") === "kind"),
    "未同意就返回了联系值或图片凭据",
  );
  hidden(panel, owner);
  await maskedContact(page, owner, expected.length - 1);
}

async function maskedContact(page, owner, count) {
  const contact = section(page);
  await contact.locator(".qr-locked").first().waitFor();
  await contact
    .locator(".contact-links button[data-locked]")
    .filter({ hasText: "同意后可看" })
    .waitFor();
  const icons = contact.locator(".qr-locked");
  check(
    (await icons.count()) === count && !(await contact.locator(".qr-list img").count()),
    "锁定区域应当只有占位图",
  );
  const masked = await icons.evaluateAll((rows) =>
    rows.every((button) => {
      const image = button.querySelector(".qr-image");
      return (
        button.querySelector("svg") &&
        image?.tagName === "SPAN" &&
        getComputedStyle(image).filter.includes("blur")
      );
    }),
  );
  check(masked, "锁定区域缺少小锁或通用模糊图");
  hidden(await page.content(), owner);
  hidden(
    await page.evaluate(() =>
      Array.from(document.images, (image) => image.currentSrc || image.src),
    ),
    owner,
  );
}

export async function position(page) {
  const contact = section(page);
  await ready(page);
  const { boxes, scroll, paper } = await contact.evaluate((root) => {
    const box = (selector) => {
      const { x, y, width, height } = root.querySelector(selector).getBoundingClientRect();
      return { x, y, width, height };
    };
    const boxes = {
      title: box("#contact-heading"),
      portrait: box(".contact-portrait"),
      code: box(".qr-image"),
      links: box(".contact-links"),
      text: box(".contact-links button"),
    };
    const pane = root.closest(".paper-scroll") ?? document.scrollingElement;
    const scroll = { top: pane.scrollTop, max: Math.max(0, pane.scrollHeight - pane.clientHeight) };
    const paper = root.closest(".profile-document").getBoundingClientRect();
    return { boxes, scroll, paper: { x: paper.x, y: paper.y } };
  });
  const cutoff = (await bar(page).boundingBox()).y;
  const { width } = page.viewportSize();
  for (const item of Object.values(boxes))
    check(
      item.width > 0 &&
        item.height > 0 &&
        item.x >= 0 &&
        item.x + item.width <= width + 1 &&
        item.y >= 0 &&
        item.y + item.height <= cutoff + 1,
      "联系我未完整显示或被底栏挡住",
    );
  if (width === 390)
    check(
      boxes.code.width <= boxes.portrait.width && boxes.code.height <= boxes.portrait.height,
      "手机上的二维码比头像大",
    );
  return { boxes, scroll, paper, loaded: await page.evaluate(() => performance.timeOrigin) };
}

// 收件人的理由栏在同意后收起，滚到末尾时视口会自然回落。纸面上的几处位置仍须完全一致。
export function receiverPosition(before, after) {
  const relative = (reading) => {
    const { boxes, paper, loaded } = reading;
    const entries = Object.entries(boxes).map(([key, item]) => [
      key,
      { ...item, x: item.x - paper.x, y: item.y - paper.y },
    ]);
    return { boxes: Object.fromEntries(entries), loaded };
  };
  const original = relative(before);
  const current = relative(after);
  samePosition(original, current);
  const top = Math.min(before.scroll.top, after.scroll.max);
  check(Math.abs(top - after.scroll.top) <= 1, "收件人点同意后跳离了原来阅读的位置");
  return { before: original.boxes, after: current.boxes, scroll: [before.scroll, after.scroll] };
}

export function samePosition(first, after) {
  check(first.loaded === after.loaded, "联系栏变化时页面被重新加载");
  for (const key of Object.keys(first.boxes)) {
    const a = first.boxes[key],
      b = after.boxes[key];
    if (!isDeepStrictEqual(a, b)) console.error("尺寸差异", key, a, b);
    check(isDeepStrictEqual(a, b), "同意前后的位置或大小发生变化");
  }
}

export async function center(page) {
  await page.bringToFront();
  const contact = section(page);
  await contact.waitFor();
  await ready(page);
  await contact.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
  await ready(page);
}

function validateAddress(address) {
  const url = new URL(address, site);
  check(
    url.origin === site &&
      /^\/api\/profiles\/[^?]+\/contacts\/images\/[^/]+$/.test(url.pathname) &&
      !!url.searchParams.get("ticket"),
    "示意图必须来自本站临时凭据",
  );
  return url;
}

export async function readImage(viewer, address, expected) {
  const url = validateAddress(address);
  const response = await viewer.page.request.get(url.href, { maxRedirects: 0, timeout: 15000 });
  try {
    if (!expected) {
      check(
        [401, 403, 404].includes(response.status()) &&
          !response.headers()["content-type"]?.includes("image/"),
        "旧地址或其他读者仍能取图",
      );
      return;
    }
    const headers = response.headers();
    check(
      response.status() === 200 &&
        headers["content-type"]?.includes("image/png") &&
        headers["cache-control"]?.includes("no-store") &&
        headers["cache-control"]?.includes("private"),
      "示意图未按授权私有且禁止缓存",
    );
    check((await response.body()).equals(expected), "网页显示的图与本机生成的示意图不符");
  } finally {
    await response.dispose();
  }
}

export async function visibleImage(viewer, owner, code) {
  const image = section(viewer.page)
    .getByAltText(code.title, { exact: true })
    .and(section(viewer.page).locator(".qr-list img"));
  await image.waitFor();
  await image.evaluate((node) => node.decode());
  const address = await image.getAttribute("src");
  check(validateAddress(address).pathname.endsWith("/" + code.kind), "联系图片种类有误");
  await readImage(viewer, address, code.bytes);
  exclude(address, owner.contact, viewer.contact);
  return address;
}

const unsafe =
  /127\.0\.0\.1|localhost|https?:|[a-z]:\\|[^\s@]+@[a-z\d]|(?:\d[ -]?){7}|sk-[a-z\d]+|secret|bearer|ticket=|walk-|sample[a-f0-9]{12}|amber/iu;

async function safeFrame(page, people) {
  await fits(page);
  const text = await page.locator("body").innerText();
  const inputs = await page
    .locator("textarea:visible,input:visible")
    .evaluateAll((rows) => rows.map((row) => row.value).join("\n"));
  let content = text + "\n" + inputs;
  for (const person of people) {
    exclude(content, person.initial);
    check(person.contact.endsWith("@demo.invalid"), "只允许使用虚构示意邮箱");
    content = content.replaceAll(person.contact, "");
  }
  check(!unsafe.test(content), "画面出现不宜公开的内容");
  const sources = await page
    .locator("img:visible")
    .evaluateAll((rows) => rows.map((image) => image.currentSrc || image.src));
  for (const src of sources) {
    const url = new URL(src, site);
    check(url.origin === site && !/amber|references/i.test(url.pathname), "画面包含未经核对的图片");
    if (url.pathname.includes("/contacts/images/")) validateAddress(src);
  }
  check(!(await page.locator("canvas:visible").count()), "画面包含未知画布");
}

export function camera(folder, people, filming) {
  return async (page, delay, name) => {
    await page.mouse.move(1, 1);
    await ready(page);
    await safeFrame(page, people);
    if (filming && delay) {
      await page.waitForTimeout(delay);
      await safeFrame(page, people);
    }
    if (name) await shot(page, folder, "contact-" + name);
  };
}
