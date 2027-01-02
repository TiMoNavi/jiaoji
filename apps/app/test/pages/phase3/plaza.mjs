// node --import tsx apps/app/test/pages/phase3/plaza.mjs <仓库外目录>
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import {
  ContentReport,
  CreateContentReport,
  CreatePost,
  EventPost,
  PostComment,
} from "@jiaoji/schema";
import { fixtureFor, openFixtures, origin } from "./backend.mjs";
import { outputFolder, shot, viewports, withReview } from "./capture.mjs";
import { eventFor } from "./events.mjs";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const picture = `<svg xmlns="http://www.w3.org/2000/svg" width="760" height="440" viewBox="0 0 760 440">
  <path fill="#dcd4ff" d="M0 0h760v440H0z"/>
  <circle fill="#fff9c3" cx="552" cy="98" r="64"/>
  <path fill="#f4f0ff" d="M0 235L125 114L292 229L442 137L760 213V440H0Z"/>
  <path fill="#b3dbea" d="M0 248H760V440H0Z"/>
  <path fill="#4c3992" d="M60 269L383 90L700 269L650 296L377 194L110 296Z"/>
  <path fill="#fbfbfe" d="M60 269L383 90L254 237L110 296ZM383 90L700 269L424 193Z"/>
  <path fill="#443188" d="M188 343L523 313L314 402Z"/>
  <path fill="#d8f86e" d="M188 343L523 313L347 360L314 402Z"/>
</svg>`;

function post(body, time, images = [], notice = false) {
  return EventPost.parse({
    id: randomUUID(),
    body,
    created_at: time,
    edited_at: null,
    author: {
      display_name: notice ? "活动小组" : "方屿",
      handle: null,
      role: notice ? "organizer" : "member",
    },
    kind: notice ? "announcement" : "post",
    pinned: notice,
    like_count: 0,
    liked: false,
    comment_count: 0,
    images,
    can_edit: false,
    can_delete: false,
    can_pin: false,
  });
}

function dataFor({ home, member }) {
  const image = { id: randomUUID(), width: 760, height: 440 };
  const at = (minutes) => new Date(Date.parse(home.as_of) - minutes * 60_000).toISOString();
  const notice = post("下午的分享移到二楼，带上你的作品来试讲。", at(18), [], true);
  const original = post("纸桥刚搭好，想一起来试试承重吗？", at(5), [image]);
  const organizer = member.viewer.role === "organizer";
  return {
    eventId: home.event_id,
    now: home.as_of,
    organizer,
    original,
    notice,
    posts: [notice, original],
    images: [image],
    reports: [],
    comments: [],
    author: { display_name: "苏桥", handle: null, role: member.viewer.role },
  };
}

function submitReport(data, body) {
  const submission = CreateContentReport.parse(body);
  assert.equal(submission.target_kind, "post");
  assert.equal(submission.target_id, data.original.id);
  assert.equal(submission.reason, "harassment");
  const report = ContentReport.parse({
    id: randomUUID(),
    event_id: data.eventId,
    target_id: submission.target_id,
    target_kind: submission.target_kind,
    activity_id: null,
    created_at: data.now,
    resolved_at: null,
    version: 1,
    status: "pending",
    reason: submission.reason,
  });
  data.reports.push(report);
  return report;
}

function publish(data, body) {
  const submission = CreatePost.parse(body);
  const { kind, image_ids } = submission;
  assert.equal(kind, data.organizer ? "announcement" : "post");
  const images = image_ids.map((id) => data.images.find((row) => row.id === id));
  const saved = EventPost.parse({
    ...post(submission.body, data.now, images),
    kind,
    author: data.author,
    can_edit: true,
    can_delete: true,
    can_pin: data.organizer,
  });
  data.posts.unshift(saved);
  return saved;
}

function postRoute(data, path, request, query) {
  const { original, posts, author, comments } = data;
  const read = request.method() === "GET";
  const base = "/posts/" + original.id;
  if (path === "/posts" && read) {
    const kind = query.get("kind");
    const mine = query.get("mine");
    const items = posts.filter((row) => (!kind || row.kind === kind) && (!mine || row.can_edit));
    return { items, next_cursor: null };
  }
  if (path === "/posts") return publish(data, request.postDataJSON());
  if (path === base && read) return original;
  if (path === base + "/comments") {
    if (read) return { items: comments };
    const { body } = request.postDataJSON();
    const reply = PostComment.parse({
      id: randomUUID(),
      body,
      created_at: data.now,
      author,
      can_delete: true,
    });
    comments.push(reply);
    original.comment_count++;
    return reply;
  }
  if (path === base + "/like" && !read) {
    original.liked = !original.liked;
    original.like_count = Number(original.liked);
    return { liked: original.liked, like_count: original.like_count };
  }
  return null;
}

function fixtureReply(data, path, request, url) {
  if (path === "/images" && request.method() === "POST") {
    assert.equal(request.headers()["content-type"], "image/jpeg");
    assert.deepEqual([...request.postDataBuffer().subarray(0, 2)], [255, 216]);
    const width = Number(url.searchParams.get("w"));
    const height = Number(url.searchParams.get("h"));
    const image = { id: randomUUID(), width, height };
    data.images.push(image);
    return { json: image };
  }
  if (path.startsWith("/images/")) return { contentType: "image/svg+xml", body: picture };
  if (path === "/photos") {
    const items = data.posts.flatMap((row) =>
      row.images.map((image) => ({
        ...image,
        post_id: row.id,
        created_at: row.created_at,
      })),
    );
    return { json: { items } };
  }
  if (path.endsWith("/content-reports")) {
    if (request.method() === "POST") return { json: submitReport(data, request.postDataJSON()) };
    assert.equal(url.searchParams.get("scope"), "mine");
    const items = path === "/content-reports" ? data.reports : [];
    return { json: { items, next_cursor: null } };
  }
  const json = postRoute(data, path, request, url.searchParams);
  return json ? { json } : null;
}

async function prepare(page, test) {
  const data = dataFor(test.event);
  const root = "/api/events/" + data.eventId;
  await page.route(origin + root + "/**", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.slice(root.length);
    const result = fixtureReply(data, path, request, url);
    if (!result) return route.fallback();
    return route.fulfill(result);
  });
  await page.goto(origin + test.event.route);
  await page.locator('.mh-slot[data-kind="plaza"]').click();
  await page.getByText(data.original.body, { exact: true }).waitFor();
  return data;
}

async function discuss(page) {
  const post = page.locator('.pz-post[data-kind="post"]').first();
  await button(post, "赞").click();
  await post.getByRole("button", { name: /^已赞/ }).waitFor();
  await button(post, "评论").click();
  const detail = page.getByRole("dialog", { name: "帖子详情" });
  await detail.getByLabel("写评论").fill("我带了一盒彩色纸，马上来。");
  await button(detail, "发送").click();
  await detail.getByText("我带了一盒彩色纸，马上来。", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await detail.waitFor({ state: "hidden" });
}

async function report(page, folder) {
  await button(page.locator('.pz-post[data-kind="post"]').first(), "举报").click();
  const dialog = page.getByRole("dialog", { name: "举报广场帖子" });
  await dialog.getByLabel("打扰他人").check();
  await shot(page, folder, "plaza-report");
  await button(dialog, "提交举报").click();
  await button(dialog, "完成").click();
  await button(page, "我的举报").click();
  const history = page.getByRole("dialog", { name: "我的举报" });
  await history.getByText("待核查", { exact: true }).waitFor();
  assert.equal(await button(history, "核查").count(), 0);
  await shot(page, folder, "plaza-mine");
  await page.keyboard.press("Escape");
  await history.waitFor({ state: "hidden" });
}

async function pickImage(page, editor) {
  const media = await page.evaluate(async (svg) => {
    const image = new Image();
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext("2d").drawImage(image, 0, 0);
    return canvas.toDataURL().split(",")[1];
  }, picture);
  await editor.locator('input[type="file"]').setInputFiles({
    name: "paper-bridge.png",
    mimeType: "image/png",
    buffer: Buffer.from(media, "base64"),
  });
  await editor.locator('li[data-status="done"]').waitFor();
}

async function edit(page, folder, organizer) {
  const name = organizer ? "发公告" : "发帖";
  const text = organizer ? "展台布置完成，欢迎来试试。" : "带着纸桥去二楼试讲了。";
  await button(page, name).click();
  const editor = page.getByRole("dialog", { name, exact: true });
  const area = editor.getByLabel("正文", { exact: true });
  await area.fill(text);
  if (!organizer) {
    assert.equal(await editor.getByRole("group", { name: "类型" }).count(), 0);
    await button(editor, "取消").click();
    await editor.waitFor({ state: "hidden" });
    await button(page, name).click();
    await editor.getByText(/已恢复/).waitFor();
    assert.equal(await area.inputValue(), text);
    await pickImage(page, editor);
  }
  await shot(page, folder, organizer ? "plaza-announce" : "plaza-compose");
  await button(editor, "发布").click();
  await editor.waitFor({ state: "hidden" });
  await page.locator(".pz-feed").getByText(text, { exact: true }).waitFor();
}

async function verifyPhotoPost(page, folder, data) {
  const original = page.getByRole("complementary", { name: "照片原帖" });
  await button(original, "查看原帖和点赞").waitFor();
  await shot(page, folder, "plaza-lightbox");
  await button(original, "查看原帖和点赞").click();
  await original.getByText(data.original.body, { exact: true }).waitFor();
  await button(original, "已赞 · 1").click();
  await button(original, "赞原帖 · 0").click();
  await button(original, "已赞 · 1").waitFor();
  assert.equal(data.original.like_count, 1);
  await shot(page, folder, "plaza-original");
}

async function memberFlow(page, test, folder) {
  const data = await prepare(page, test);
  await shot(page, folder, "plaza");
  await button(page.locator(".pz-filters"), "公告").click();
  await page.getByText(data.original.body).waitFor({ state: "hidden" });
  await page.getByText(data.notice.body).waitFor();
  await button(page.locator(".pz-filters"), "全部").click();
  await discuss(page);
  await report(page, folder);
  await edit(page, folder, false);
  await button(page.locator(".pz-filters"), "我的").click();
  await page.getByText(data.original.body).waitFor({ state: "hidden" });
  assert.equal(data.reports.length, 1);
  assert.equal(data.comments.length, 1);
  await button(page, "活动主页").click();
  await button(page, "相册").click();
  await button(page, "查看第 2 张照片").waitFor();
  await shot(page, folder, "plaza-album");
  await button(page, "查看第 1 张照片").click();
  await page.keyboard.press("ArrowRight");
  await page.getByText("2 / 2", { exact: true }).waitFor();
  await verifyPhotoPost(page, folder, data);
  await page.keyboard.press("Escape");
}

async function restricted(page, test, folder) {
  const data = await prepare(page, test);
  assert.equal(await button(page, "发帖").count(), 0);
  await page.getByText(/仅主办方能发帖/).waitFor();
  await shot(page, folder, "plaza-restricted");
  await discuss(page);
  assert.equal(data.comments.length, 1);
  assert.equal(data.original.like_count, 1);
  assert.equal(await page.locator('input[type="file"]').count(), 0);
}

async function organizer(page, test, folder) {
  const data = await prepare(page, test);
  await button(page.locator(".pz-filters"), "公告").click();
  await page.getByText(data.original.body).waitFor({ state: "hidden" });
  await edit(page, folder, true);
  assert.equal(data.posts[0].kind, "announcement");
}

async function closed(page, test, folder) {
  const url = origin + test.event.route;
  for (const panel of ["plaza", "album"]) {
    await page.goto(url + "#" + panel);
    await page.getByText(/这个板块暂未开放/).waitFor();
    assert.equal(await page.locator(".pz-post,.pz-album").count(), 0);
    if (panel === "album") await shot(page, folder, "plaza-closed");
    await button(page, "活动主页").click();
    await page.locator(".mh-guide").waitFor();
    assert.equal(await page.locator('.mh-slot[data-kind="plaza"]').count(), 0);
    assert.equal(await button(page, "相册").count(), 0);
  }
  assert.equal(
    test.requests.some((row) => /\/(posts|photos|images)(\/|$)/.test(row.path)),
    false,
  );
}

function disablePlaza(event) {
  event.member.settings.plaza.enabled = false;
  event.home.plaza = { can_post: false, album: false };
  const slot = event.home.slots.find((item) => item.kind === "plaza");
  Object.assign(slot, { status: "closed", detail: "未开启", focus: false });
}

async function verify(browser, fixtures, viewport, folder) {
  for (const action of [memberFlow, restricted, organizer, closed]) {
    const event = await eventFor(1);
    if (action === closed) disablePlaza(event);
    if (action === restricted) {
      event.home.plaza.can_post = false;
      event.member.settings.plaza.posting = "organizer";
    }
    if (action === organizer) event.member.viewer.role = "organizer";
    const test = fixtureFor(event);
    fixtures.use(test);
    await withReview(browser, viewport, test, true, (page) => action(page, test, folder));
    console.info("广场通过", viewport.width, action.name);
  }
}

async function main() {
  const folder = await outputFolder(process.argv[2]);
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
  try {
    const fixtures = await openFixtures(browser);
    try {
      for (const viewport of viewports) await verify(browser, fixtures, viewport, folder);
    } finally {
      fixtures.close();
    }
  } finally {
    await browser.close();
  }
}

await main();
