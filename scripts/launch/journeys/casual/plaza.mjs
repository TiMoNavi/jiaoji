import assert from "node:assert/strict";
import { button, capture, guide, text } from "./shared.mjs";

const message = "在旧码头歇脚时画了一张小卡片。有人想沿着芦苇荡再往前走一段吗？";

async function picture(image) {
  await image.scrollIntoViewIfNeeded();
  await image.evaluate((node) => node.decode());
  const src = await image.getAttribute("src");
  assert.ok(src);
  return new URL(src, image.page().url()).pathname;
}

async function publishPhoto(c, page) {
  await button(page, "发帖").click();
  const editor = page.getByRole("dialog", { name: "发帖" });
  await editor.getByLabel("正文", { exact: true }).fill(message);
  await editor.locator('input[type="file"]').setInputFiles(await c.picture("walker"));
  const preview = editor.locator('.pz-attach [data-status="done"] img');
  const problem = editor.getByRole("alert").first();
  await preview.or(problem).first().waitFor({ timeout: 35000 });
  if (await problem.isVisible()) {
    await capture(c, "walker", "07-upload-error", "上传时页面显示错误", problem);
    throw new Error(await problem.innerText());
  }
  await preview.evaluate((node) => node.decode());
  await capture(c, "walker", "07-photo", "写好帖子，配图上传完成", preview);
  await button(editor, "发布").click();
  await editor.waitFor({ state: "hidden" });
}

async function openPlaza(page, event) {
  await guide(page, event).waitFor();
  await page.locator('.mh-slot[data-kind="plaza"]').click();
  await button(page, "发帖").waitFor();
  return page.locator(".pz-list .pz-post").filter({ hasText: message });
}

async function walkerPost(c, event) {
  const page = await c.go("walker", event.home);
  const post = await openPlaza(page, event);
  if (!(await post.count())) {
    await capture(c, "walker", "07-plaza", "打开广场，可以直接发帖", button(page, "发帖"));
    await publishPhoto(c, page);
  }
  await text(post, message).waitFor();
  assert.equal(await post.count(), 1);
  assert.equal(await post.locator(".pz-who h3").innerText(), c.names.walker);
  const image = await picture(post.locator(".pz-images img"));
  await capture(c, "walker", "07-post", "广场里出现了刚发的图文", post);
  return image;
}

async function peerAlbum(c, event, image) {
  const page = await c.go("peer", event.home);
  await guide(page, event).waitFor();
  const album = page.locator('.mh-slot[data-kind="album"]');
  await album
    .or(button(page.locator(".mh-more"), "相册"))
    .first()
    .click();
  const photo = button(page, "查看第 1 张照片");
  assert.equal(await picture(photo.locator("img")), image, "不是刚发布的那张图");
  await capture(c, "peer", "07-album", "另一位参加者从相册看到了这张图", photo);
  await photo.click();
  const dialog = page.getByRole("dialog", { name: "查看大图" });
  await button(dialog, "查看原帖和点赞").click();
  const original = dialog.locator(".pz-photo-post");
  await text(original, message).waitFor();
  assert.equal(await original.locator("strong").innerText(), c.names.walker + " 的原帖");
  await capture(c, "peer", "07-source", "从照片打开原帖，作者和图文对得上", original);
  const like = original.getByRole("button");
  if ((await like.getAttribute("aria-pressed")) === "false") await like.click();
  const liked = original.locator('button[aria-pressed="true"]').filter({ hasText: /已赞 · 1$/u });
  await capture(c, "peer", "07-like", "点了赞，原帖赞数为 1", liked);
}

export async function exchange(c, event) {
  const image = await walkerPost(c, event);
  await peerAlbum(c, event, image);
  const post = await openPlaza(await c.go("walker", event.home), event);
  const count = post.locator('button[aria-pressed="false"] em').filter({ hasText: /^1$/u });
  await capture(c, "walker", "07-reaction", "回到自己的帖子，看到新增的一个赞", count);
}
