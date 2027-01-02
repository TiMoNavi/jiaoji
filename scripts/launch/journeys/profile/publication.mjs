import assert from "node:assert/strict";
import { assertMatch, button, dialog, journal, mark, shot, stage, studio } from "./common.mjs";
import { profiles, typo } from "./people.mjs";

const recommendation = (preview) =>
  preview.getByRole("checkbox", { name: /允许同场的人用 AI 找到我/ });
const publicPage = (preview) => preview.getByRole("checkbox", { name: /未登录访客/ });

export async function startPreview(page) {
  const review = stage(page, "review");
  const confirm = button(review, /^都对，(确认 \d+ 项再预览|看看效果)$/);
  await confirm.click();
  const preview = page.getByRole("region", { name: "预览与发布" });
  await preview.locator('.pv-card[data-tier="brief"]').waitFor();
  await recommendation(preview).waitFor();
  return preview;
}

export async function withoutContacts(view) {
  for (const name of ["联系方式", "主页二维码"]) {
    const remove = button(view.getByRole("group", { name, exact: true }), "去掉");
    await remove.click();
    assert.equal(await remove.getAttribute("aria-pressed"), "true");
  }
}

export async function checkPaper(scope, publicView) {
  const document = scope.locator(".profile-document");
  const { headline, part, need } = profiles.maker;
  await document.locator(".cover-intro").filter({ hasText: headline }).waitFor();
  const text = await document.innerText();
  assert(!text.includes(typo), "本人已经修正的错字仍出现在说明书里");
  assert.equal(text.includes(part), !publicView, "同场分工的可见范围与设置不符");
  assert.equal(text.includes(need), !publicView, "本场需要的可见范围与设置不符");
}

async function inspect(c, role, preview) {
  await button(preview, "完整画像").click();
  const full = preview.locator(".pv-manual");
  const cover = full.locator(".cover-intro").filter({ hasText: profiles[role].headline });
  await cover.waitFor();
  if (role === "maker") await checkPaper(full, false);
  await shot(
    c,
    role,
    "03-" + role + "-preview",
    c.names[role] + "核对同场成员能看到的完整画像。",
    cover,
  );
  if (role !== "maker") return;
  await button(preview, "分享版").click();
  const share = preview.locator(".draft-share");
  await withoutContacts(share);
  await checkPaper(share, true);
  await shot(
    c,
    role,
    "03-share-preview",
    "林禾核对分享版，隐藏同场分工、本场需要和联系方式。",
    share.locator(".cover-intro"),
  );
}

export async function publish(c, role, page, preview, external, id) {
  await button(preview, "确认并发布").click();
  const receipt = dialog(page, "发布好了");
  await receipt.waitFor();
  await page.waitForFunction(() => {
    const tools = document.querySelector(".pp-share-modal .tp-share-actions");
    return tools && Number(getComputedStyle(tools).opacity) >= 0.98;
  });
  const account = await c.read(role, "/api/me");
  assert(
    account.profile_published_at && account.public_page === external,
    "发布或场外公开状态不符",
  );
  assert.equal(await button(receipt, "复制链接").count(), external ? 1 : 0);
  await assertMatch(c, role, true);
  const note = external ? "访客可以打开链接。" : "未向场外访客开放。";
  await shot(c, role, id, c.names[role] + "已发布画像，" + note, receipt.locator("h2"));
}

export async function publishDraft(c, role, page) {
  const external = role === "maker";
  const id = "03-" + role;
  await shot(
    c,
    role,
    id + "-review",
    c.names[role] + "逐项核对草稿和内容来源。",
    studio(page).locator(".iv-review h1"),
  );
  const preview = await startPreview(page);
  assert(!(await publicPage(preview).isChecked()), "首次进入预览时场外公开选项已勾选");
  if (external) await publicPage(preview).check();
  await recommendation(preview).check();
  await inspect(c, role, preview);
  const label = external ? "同时打开访客链接" : "只在活动里使用";
  await shot(
    c,
    role,
    id + "-consent",
    c.names[role] + "允许推荐，" + label + "。",
    recommendation(preview),
  );
  await publish(c, role, page, preview, external, id + "-published");
  await mark(c, role + "Published");
}

export async function republish(c, page) {
  const preview = await startPreview(page);
  assert(!(await publicPage(preview).isChecked()), "重新发布不应沿用先前的站外授权");
  assert(await recommendation(preview).isChecked(), "重新发布时推荐设置变化");
  await shot(
    c,
    "maker",
    "04-restrict",
    "林禾保留同场推荐，不再勾选场外公开。",
    publicPage(preview),
  );
  await publish(c, "maker", page, preview, false, "04-republished");
}

export async function alreadyPublished(c, role, page) {
  if (journal(c)[role + "Published"]) return true;
  const account = await c.read(role, "/api/me");
  if (!account.profile_published_at) return false;
  assert(account.public_page === (role === "maker"), "已有发布结果与预期不符，先核对上次回执");
  await assertMatch(c, role, true);
  await c.go(role, "/me");
  const cover = page
    .locator(".paper-home .cover-intro")
    .filter({ hasText: profiles[role].headline });
  await shot(
    c,
    role,
    "03-" + role + "-published",
    c.names[role] + "重新打开已发布的说明书。",
    cover,
  );
  await mark(c, role + "Published");
  return true;
}
