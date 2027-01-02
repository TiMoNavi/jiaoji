import assert from "node:assert/strict";
import { button, dialog, draft, shot, stage, studio } from "./common.mjs";
import { profiles, typo } from "./people.mjs";

async function next(page, name) {
  const scope = studio(page);
  const previous = stage(page, await scope.getAttribute("data-interview-step"));
  await button(scope, name).click();
  await previous.waitFor({ state: "hidden" });
}

export async function answer(c, role, page, key, text) {
  const sheet = stage(page, key).locator(".iv-sheet");
  const input = sheet.locator("textarea");
  await input.fill(text);
  if (key === "offer") await sheet.getByLabel("帮助类型").selectOption("skill");
  if (role === "partner" || key === "headline")
    await shot(
      c,
      role,
      "03-" + role + "-" + key,
      c.names[role] + "亲手写下" + (await input.getAttribute("aria-label")) + "。",
      input,
    );
  await next(page, "下一步");
}

async function manualStep(c, role, page, step) {
  switch (step) {
    case "welcome":
      return next(page, "接着聊");
    case "sources":
      // 这个按钮保存空的资料选择，进入逐条手填。旁边的“让小云来访谈”才会请求模型。
      return next(page, "没有，直接聊");
    case "made":
    case "part":
    case "offer":
      return answer(c, role, page, step, profiles[role][step]);
    case "need":
      return next(page, "还没想好");
    case "photos":
      return next(page, "先用默认头像");
    default:
      throw new Error("手填流程停在未识别的页面 " + step);
  }
}

export async function manual(c, role, page) {
  await page.locator(".mh-profile").click();
  const scope = studio(page);
  for (let i = 0; i < 9; i++) {
    await scope.locator(".iv-sheet").waitFor();
    const step = await scope.getAttribute("data-interview-step");
    if (step === "review") return page;
    await manualStep(c, role, page, step);
  }
  throw new Error("手填没有进入核对页");
}

function factRow(page, fact) {
  return page
    .locator(".iv-facts li")
    .filter({ has: page.locator("p").and(page.getByText(fact.text, { exact: true })) });
}

async function editRow(page, fact) {
  await button(factRow(page, fact), "修改与权限").click();
  return dialog(page, "修改画像内容");
}

async function saveChanges(editor, audience) {
  await editor.getByRole("combobox", { name: /可见范围/ }).selectOption(audience);
  await editor.getByRole("checkbox", { name: /用于判断是否合适/ }).check();
  await editor.getByRole("checkbox", { name: /写入推荐理由/ }).check();
  await button(editor, /^(确认并保存修改|保存范围)$/).click();
  await editor.waitFor({ state: "hidden" });
}

export function partnerPart(profile) {
  const { part } = profiles.partner;
  const rows = profile.facts.filter(
    (fact) => fact.block === "projects" && fact.text === part && fact.data.description === part,
  );
  assert.equal(rows.length, 1, "陈屿手填的分工应恰好有一条");
  const [row] = rows;
  assert.equal(row.status, "confirmed");
  assert(
    row.aiUse.includes("match_rank") && row.aiUse.includes("match_cite"),
    "分工未保留推荐用途",
  );
  return row;
}

export async function restrictPartnerPart(c, page) {
  const { profile } = await draft(c, "partner");
  const part = partnerPart(profile);
  const row = factRow(page, part);
  if (part.audience === "public") {
    await row.getByText("已确认 · 公开", { exact: true }).waitFor();
    const editor = await editRow(page, part);
    assert.equal(await editor.getByLabel("详细说明").inputValue(), profiles.partner.part);
    await saveChanges(editor, "event");
  }
  const saved = partnerPart((await draft(c, "partner")).profile);
  assert(saved.id === part.id && saved.audience === "event", "分工没有保存为同场成员可见");
  await row.getByText("已确认 · 同场成员", { exact: true }).waitFor();
  await shot(c, "partner", "04-part", "陈屿把自己写的项目分工改为仅同场成员可见。", row);
}

export async function headline(c, role, page) {
  const { profile } = await draft(c, role);
  const line = profile.facts.find((fact) => fact.block === "cover");
  const text = profiles[role].headline;
  if (!line) {
    await button(studio(page), "补一句介绍").click();
    return answer(c, role, page, "headline", text);
  }
  if (line.data.headline === text && line.audience === "public") return;
  const editor = await editRow(page, line);
  await editor.getByLabel("一句话介绍").fill(text);
  const summary = editor.getByLabel("内容摘要");
  if (await summary.isVisible()) await summary.fill(text);
  await saveChanges(editor, "public");
}

async function supplement(c, page, key, label, value) {
  const action = button(studio(page), label);
  if (await action.isVisible()) {
    await action.click();
    await answer(c, "maker", page, key, value);
    await stage(page, "review").locator(".iv-review").waitFor();
  }
}

// 错字是这次演练里本人手填的，不能把它算作模型错误。
async function correctPart(c, page) {
  const { part } = profiles.maker;
  await supplement(c, page, "part", "补充分工", typo);
  const { profile } = await draft(c, "maker");
  const row = profile.facts.find((f) => f.data.description === typo || f.data.description === part);
  assert(row, "没有找到林禾手填的分工");
  if (row.data.description === part && row.audience === "event") return;
  const editor = await editRow(page, row);
  const input = editor.getByLabel("详细说明");
  assert((await input.inputValue()) === typo, "没有找到本轮需要更正的错字");
  await shot(c, "maker", "03-typo", "林禾在自己填写的分工里发现“陆标”写错了。", input);
  await input.fill(part);
  await saveChanges(editor, "event");
  const corrected = page.locator(".iv-facts li").filter({ hasText: part });
  await corrected.getByText(/已确认 · 同场成员/).waitFor();
  await shot(c, "maker", "03-corrected", "林禾把“陆标”改为“路标”，只让同场成员看分工。", corrected);
}

async function localNeed(c, page) {
  const scope = studio(page);
  const { need } = profiles.maker;
  const card = scope.locator(".iv-saved").filter({ hasText: "这场想找" });
  await card
    .getByText(/还没填写|前端搭档/)
    .first()
    .waitFor();
  if (await card.getByText(need).isVisible()) return;
  await button(card, "去看看").click();
  const input = scope.getByLabel("这场想找");
  await input.fill(need);
  await button(scope, "同场的人能看到").click();
  await shot(c, "maker", "03-need", "林禾只在这次黑客松里找手机地图前端搭档。", input);
  await next(page, "保存并继续");
  await card.getByText(need).waitFor();
}

export async function completeDraft(c, page) {
  await supplement(c, page, "made", "补充经历", profiles.maker.made);
  await supplement(c, page, "offer", "能帮什么", profiles.maker.offer);
  await correctPart(c, page);
  await headline(c, "maker", page);
  await localNeed(c, page);
}
