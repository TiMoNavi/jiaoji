import assert from "node:assert/strict";
import { copyFile, readFile } from "node:fs/promises";
import {
  applyToTeam,
  checkMembership,
  createTeam,
  processRequest,
  titledCard,
} from "./event/team.mjs";
import { advance, followGuide, prepareTimeline } from "./event/timeline.mjs";
import {
  button,
  click,
  download,
  enterBoard,
  exact,
  field,
  home,
  part,
  projectName,
  shot,
  teamName,
  visit,
} from "./event/ui.mjs";

const description = "从江畔工坊走到渡口，地图会在岔路前提示哪里有台阶，给出通往缓坡的另一条路。";
const progress = "两处转角已经能跟随定位弹出提示，试走时发现桥下还需要一张实景照片。";
const tagline = "提前一个转角，知道去哪里找坡道。";
const gaps = ["路线摄影", "轮椅使用者试走"];
const file = "转角路标插图.png";

async function writeEntry(c, area) {
  await click(area, "提交作品");
  const form = area.locator("form.ac-form");
  await field(form, "作品名称").fill(projectName);
  await field(form, "作品简介").fill(description);
  await field(form, "一句话介绍").fill(tagline);
  await field(form, "进展和效果").fill(progress);
  await form.getByLabel(/缺口/).fill(gaps.join("、"));
  await shot(
    c,
    "maker",
    "06-write",
    "林禾填写转角路标的介绍、进展，还需要拍摄和试走的伙伴",
    form.getByRole("textbox", { name: "一句话介绍", exact: true }),
  );
  await click(form, "提交作品");
}

async function checkEntry(c, area, own) {
  const card = titledCard(area, projectName);
  if (own) await exact(card, "本队作品").waitFor();
  await card.locator(".ac-meta").filter({ hasText: teamName }).waitFor();
  for (const role of ["maker", "partner"])
    await card.locator(".ac-muted").filter({ hasText: c.names[role] }).waitFor();
  for (const text of [description, tagline, progress]) await card.getByText(text).waitFor();
  assert.deepEqual(await card.locator(".ac-gaps li").allTextContents(), gaps);
  return card;
}

async function submit(c) {
  const area = await followGuide(c, "maker", "competing", "board");
  const existing = titledCard(area, projectName);
  await existing.or(button(area, "提交作品")).waitFor();
  if (!(await existing.isVisible())) await writeEntry(c, area);
  const card = await checkEntry(c, area, true);
  const target = await card.getAttribute("data-ac-target");
  assert(target, "作品卡片缺少编号");
  c.state.hack.project = target;
  await shot(
    c,
    "maker",
    "06-board",
    "项目看板出现慢行指南针的作品，团队成员为林禾和陈屿",
    card.getByRole("heading", { name: projectName, exact: true }),
  );
}

async function attach(c) {
  const area = await visit(c, "maker", "board");
  const card = await checkEntry(c, area, true);
  const files = card.locator(".ac-files");
  const link = button(files, file);
  await files.waitFor();
  await area.getByText("正在读取附件…").waitFor({ state: "hidden" });
  assert.equal(
    await area.getByText(/未能读取附件/).count(),
    0,
    "未能读取附件，请先核对上次上传结果",
  );
  if (!(await link.isVisible())) {
    const source = c.file("06-original.png");
    await copyFile(await c.picture("maker"), source);
    await files
      .locator('input[type="file"]')
      .setInputFiles({ name: file, mimeType: "image/png", buffer: await readFile(source) });
  }
  await link.waitFor({ timeout: 75_000 });
  await shot(c, "maker", "06-attachment", "林禾把一张 PNG 插图加到作品附件里", link);
}

async function consent(c, role) {
  const card = await checkEntry(c, await visit(c, role, "board"), true);
  const link = button(card, file);
  await link.waitFor();
  if (role === "partner") {
    const path = await download(c, link, "06-partner.png");
    assert(
      (await readFile(path)).equals(await readFile(c.file("06-original.png"))),
      "队友下载的文件与上传原图不符",
    );
    await shot(c, role, "06-shared-file", "陈屿也能在本队作品里看到并下载这张插图", link);
  }
  const yes = button(card, "同意在这张海报上署名");
  const granted = exact(card, "已同意署名");
  await yes.or(granted).waitFor();
  if (!(await granted.isVisible())) await yes.click();
  await shot(c, role, "06-consent-" + role, c.names[role] + "同意在本次项目海报上署名", granted);
}

async function poster(c) {
  const card = await checkEntry(c, await visit(c, "maker", "board"), true);
  await click(card, "预览项目海报");
  const dialog = card.page().getByRole("dialog", { name: "预览项目海报" });
  await dialog.getByRole("img", { name: projectName + "的海报" }).waitFor({ timeout: 60_000 });
  await shot(c, "maker", "06-poster", "林禾生成转角路标的项目海报，海报上有作品二维码");
  await download(c, button(dialog, "下载图片"), "06-project-download.png");
  await click(dialog, "关闭");
}

async function scan(c) {
  const { home: route, boards, project } = c.state.hack;
  const source = await c.scan(c.file("06-project-download.png"));
  const target = new URL(route, c.origin);
  target.search = new URLSearchParams({
    activity: boards.board,
    target: project,
    poster: "1",
  }).toString();
  target.hash = "board";
  assert.equal(source, target.href, "海报没有指向本场的这份作品");
  await home(c, "visitor");
  const page = await c.go("visitor", source);
  const area = page.locator(".ac-member");
  const card = await checkEntry(c, area, false);
  assert.equal(await card.getAttribute("data-ac-target"), project);
  assert.equal(await card.getAttribute("data-mine"), "false");
  await button(card, file).waitFor();
  await shot(
    c,
    "visitor",
    "06-scan",
    "周望扫描项目海报，直接看到转角路标的介绍、进展、招募需求和附件",
    card.getByRole("heading", { name: projectName, exact: true }),
  );
  await click(page.locator(".mh-subpage"), "活动主页");
  await page.locator(".mh-more").waitFor();
  await applyToTeam(c, "visitor", await enterBoard(c, page, "team"));
}

async function score(c) {
  const area = await followGuide(c, "judge", "judging", "contest");
  const card = titledCard(area, projectName);
  const form = card.locator(".ac-score");
  const saved = button(form, "修改评分");
  await button(form, "提交评分").or(saved).waitFor();
  if (!(await saved.isVisible())) {
    const points = form.getByRole("spinbutton");
    assert.equal(await points.getAttribute("max"), "10");
    await points.fill("9");
    await click(form, "提交评分");
  }
  await saved.waitFor();
  await shot(
    c,
    "judge",
    "06-score",
    "评委许岚给转角路标打了九分，公布前仍可修改",
    exact(form, "已评分 · 9 分"),
  );
}

async function vote(c, role) {
  const card = titledCard(await visit(c, role, "contest"), projectName);
  const voted = button(card, "已投，撤回");
  await button(card, "投一票").or(voted).waitFor();
  if (!(await voted.isVisible())) await click(card, "投一票");
  await voted.waitFor();
  assert.equal(await voted.getAttribute("aria-pressed"), "true");
  await shot(c, role, "06-vote-" + role, c.names[role] + "投给转角路标一票，按钮显示已投", voted);
}

export async function project(c) {
  await part(c, "timeline", prepareTimeline);
  await part(c, "competing", () => advance(c, "competing"));
  await part(c, "create-team", createTeam);
  await part(c, "apply-team", () => applyToTeam(c, "partner"));
  await part(c, "accept-team", () => processRequest(c, "partner"));
  await part(c, "check-team", checkMembership);
  await part(c, "entry", submit);
  await part(c, "picture", attach);
  for (const role of ["maker", "partner"]) await part(c, "consent-" + role, () => consent(c, role));
  await part(c, "poster", poster);
  await part(c, "scan", scan);
  await part(c, "visitor-request", () => processRequest(c, "visitor"));
  await part(c, "judging", () => advance(c, "judging"));
  await part(c, "score", score);
  for (const role of ["visitor", "later"]) await part(c, "vote-" + role, () => vote(c, role));
}
