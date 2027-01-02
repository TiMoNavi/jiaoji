import assert from "node:assert/strict";
import { basename } from "node:path";
import {
  button,
  draft,
  enter,
  finish,
  journal,
  mark,
  reserve,
  review,
  shot,
  stage,
  studio,
} from "./common.mjs";
import { speak, turn } from "./conversation.mjs";
import { continuation, introduction, resume } from "./people.mjs";

const firstStep = (c) => c.read("maker", "/api/me/profile/first-step?event_id=" + c.state.hack.id);
const maker = "maker";

async function sourceStep(c, page) {
  const source = stage(page, "sources");
  await page.locator(".mh-profile").click();
  await studio(page).locator(".iv-sheet, .tp-chat").first().waitFor();
  if (await stage(page, "welcome").isVisible()) await button(studio(page), "接着聊").click();
  if (await stage(page, "review").isVisible()) await button(studio(page), "核对资料").click();
  await source.getByLabel("上传访谈文件").waitFor({ state: "attached" });
  const file = resume(c.names.maker);
  const { materials } = await firstStep(c);
  const saved = journal(c).resumeId;
  assert(
    materials.every((row) => row.id === saved),
    "请使用本轮独立账号，不能混入旧资料",
  );
  if (!saved) await source.getByLabel("上传访谈文件").setInputFiles(file);
  const entry = source.locator("label.iv-choice").filter({ hasText: file.name });
  await entry.or(source.getByRole("alert")).first().waitFor({ timeout: 140000 });
  if (!(await entry.isVisible())) {
    await shot(
      c,
      maker,
      "03-resume-problem",
      "林禾上传简历后看到处理提示，尚未开始访谈。",
      source.getByRole("alert").first(),
    );
    throw new Error("本次简历没有完成解析，先检查网页里的上传提示");
  }
  const [chosen, ...others] = (await firstStep(c)).materials;
  assert(chosen?.id && !others.length && chosen.title === file.name && chosen.status === "ready");
  assert(!saved || saved === chosen.id);
  await mark(c, "resumeId", chosen.id);
  await entry.getByRole("checkbox").check();
  const submit = button(source, "确认 1 份资料，让小云访谈");
  await shot(c, maker, "03-resume", "林禾上传虚构简历，只勾选这一份供访谈使用。", submit);
  return submit;
}

async function reusedSource(page) {
  await page.locator(".mh-profile").click();
  const submit = button(stage(page, "welcome"), "让小云来访谈");
  await submit.waitFor();
  return submit;
}

async function openInterview(c, page, suffix) {
  const submit = suffix ? await reusedSource(page) : await sourceStep(c, page);
  const result = await turn(c, {
    role: maker,
    id: "03-opening" + suffix,
    submit,
    caption: "小云开始访谈，林禾看到第一问。",
  });
  const saved = await firstStep(c);
  assert(
    saved.material_ids?.length === 1 &&
      saved.materials.some(
        (m) =>
          m.id === saved.material_ids[0] &&
          m.id === journal(c).resumeId &&
          m.status === "ready" &&
          m.title === resume(c.names.maker).name,
      ),
    "访谈获准使用的资料与刚才勾选的简历不一致",
  );
  return result;
}

async function sidebar(c, page, id, answer) {
  const panel = page.locator('.ui-as-panel:not([inert]) .iv-sidebar[aria-label="本人草稿"]');
  const open = button(page, "Open 我的画像");
  const compact = (await page.locator(".ui-as-panel-open").getAttribute("tabindex")) === "0";
  if (compact) await open.click();
  await panel.waitFor();
  const saved = await draft(c, maker);
  const rows = saved.profile.facts.filter((f) => !saved.registration?.[f.id]);
  if (saved.profile.facts.length) await panel.locator(".profile-document").waitFor();
  const caption = rows.length
    ? "林禾在对话中打开本人草稿，核对刚才写下的内容。"
    : "林禾打开本人草稿，暂时没有新的访谈内容。";
  await shot(c, maker, id, caption);
  if (!rows.length && answer)
    await c.issue({
      ...answer,
      id,
      note: "聊完这两次经历，打开草稿仍然没看到新增内容，接着手填。",
    });
  if (compact) {
    const close = page.locator(".ui-as-panel:not([inert]) .ui-as-panel__head > button");
    await close.and(button(page, "Close 我的画像")).click();
    await panel.waitFor({ state: "hidden" });
  }
  return rows.length;
}

async function leaveAndReturn(c, page) {
  const version = (await draft(c, maker)).draft_version;
  await button(studio(page), "稍后继续").click();
  const back = page.locator(".mh-profile");
  await shot(c, maker, "03-away", "林禾点稍后继续，回到江畔造物黑客松的主页。", back);
  await back.click();
  const chat = stage(page, "chat");
  const message = chat.locator('.tp-msg[data-from="me"]').filter({ hasText: introduction });
  await message.waitFor();
  assert.equal((await draft(c, maker)).draft_version, version, "恢复访谈后草稿版本变化");
  await shot(c, maker, "03-resumed", "林禾重新进入画像页，上一轮发言还在，草稿版本未变。", message);
}

async function manualInstead(c, page) {
  const action = button(studio(page), "改用手填").and(page.locator(":enabled"));
  if (await action.isVisible()) {
    await action.click();
    await studio(page).locator(".iv-sheet").waitFor();
    await shot(c, maker, "03-fallback", "林禾从访谈切到手填，继续制作同一份画像。");
  }
  await mark(c, "interview", "manual");
}

export async function interview(c) {
  if (journal(c).interview) return;
  assert(c.ai === true, "访谈必须由主代理控费运行");
  if (journal(c).calls["03-opening"]) {
    await mark(c, "interview", "interrupted");
    throw new Error("已开始过访谈，保留现有草稿，检查对话截图后从 portrait、publishMaker 继续");
  }
  await conduct(c, "");
}

// 浏览器意外关闭后，本机对话已不在。只允许主代理在确认旧回执后单独重开一次。
export async function reopenInterview(c) {
  const { calls, interview, resumeId } = journal(c);
  assert(c.ai === true && !interview && !calls["03-next"] && !calls["03-opening-retry"]);
  assert(calls["03-opening"] === "done" && calls["03-work"] === "done");
  assert(resumeId);
  await conduct(c, "-retry");
}

async function conduct(c, suffix) {
  const page = await enter(c, maker);
  if (suffix) {
    const saved = await firstStep(c);
    assert.deepEqual(saved.material_ids, [journal(c).resumeId], "原先确认的访谈材料已变更");
  }
  if ((await openInterview(c, page, suffix)).failed) return manualInstead(c, page);
  const reply = await speak(
    c,
    "03-work" + suffix,
    introduction,
    "林禾讲清楚自己负责的访谈和原型。",
  );
  if (reply.failed) return manualInstead(c, page);
  const seen = await sidebar(c, page, "03-first-draft" + suffix);
  await leaveAndReturn(c, page);
  const next = await speak(c, "03-next", continuation, "林禾接着补充试走结果和能帮忙的事。");
  if (next.failed) return manualInstead(c, page);
  const total = await sidebar(c, page, "03-updated-draft", seen ? undefined : next.answer);
  if (!total) return manualInstead(c, page);
  await button(studio(page), "下一步").click();
  await studio(page).locator(".iv-sheet").waitFor();
  await mark(c, "interview", "done");
}

async function uploadState(c, path) {
  const { items } = await c.read(maker, "/api/materials");
  const photo = items.find((row) => row.kind === "photo" && row.title === basename(path));
  if (!photo || photo.status === "withdrawn") return "upload-failed";
  return photo.status === "failed" ? "parse-failed" : "not-ready";
}

// 图片进入材料服务时可能启动读图。已有同名成品时通过网页重新选用，不再上传。
async function uploadPicture(c, sheet) {
  const path = await c.picture(maker);
  const { items } = await c.read(maker, "/api/materials");
  const prior = items.find(
    (row) => row.kind === "photo" && row.status === "ready" && row.title === basename(path),
  );
  if (prior) {
    assert(journal(c).calls["03-upload"], "不能选用其他演练留下的同名照片");
    await sheet.getByRole("combobox", { name: /可用照片/ }).selectOption(prior.id);
  } else {
    await reserve(c, "03-upload");
    await sheet.getByLabel("选择照片").setInputFiles(path);
    const preview = sheet.getByAltText("这次选择的照片");
    await preview.or(sheet.getByRole("alert")).first().waitFor({ timeout: 140000 });
    if (!(await preview.isVisible())) {
      await finish(c, "03-upload", await uploadState(c, path));
      return;
    }
    await preview.evaluate((img) => img.decode());
    await finish(c, "03-upload", "done");
  }
  await sheet.getByLabel("可见范围").selectOption("public");
  const select = button(sheet, "使用这张照片");
  await shot(c, maker, "03-picture", "林禾为说明书选用虚构头像，核对照片和可见范围。", select);
  await select.click();
}

export async function portrait(c) {
  if (journal(c).portrait) return;
  assert(journal(c).interview && c.ai === true, "先完成访谈，再由主代理控费选择照片");
  const page = await review(c);
  await button(studio(page), "选照片").click();
  const sheet = stage(page, "photos").locator(".iv-sheet");
  await sheet.getByRole("combobox", { name: /放在哪里/ }).waitFor();
  const current = sheet.getByAltText("当前配图");
  if (!(await current.isVisible())) await uploadPicture(c, sheet);
  const problem = sheet.getByRole("alert").first();
  await current.or(problem).first().waitFor({ timeout: 30000 });
  if (await current.isVisible()) {
    await current.evaluate((img) => img.decode());
    await shot(c, maker, "03-picture-saved", "头像已出现在当前配图里。", current);
    await button(sheet, "去核对画像").click();
    await mark(c, "portrait", "selected");
  } else {
    const notice = await problem.innerText();
    const pending = /仍在审核|待审|尚未通过审核|正在审核/.test(notice);
    const upload = journal(c).calls["03-upload"];
    const status = pending ? "pending" : upload && upload !== "done" ? upload : "selection-failed";
    const caption = pending
      ? "林禾看到照片尚未通过审核，先用默认头像。"
      : "林禾尝试选图，网页提示未能使用这张照片，先用默认头像。";
    await shot(c, maker, "03-picture-" + status, caption, problem);
    await button(sheet, "先用默认头像").click();
    await mark(c, "portrait", status);
  }
}
