import { check } from "../../invitation-live-api.mjs";
import { answer, stageOf } from "../wizard.mjs";
import { button, click, exclude, fits, token, until, visit } from "./sandbox.mjs";
import { needAddress, proof, questions, room, send } from "./event.mjs";

const role = "路线设计师";
const skills = "地图绘制、用户访谈";
const corrected = "园区导览设计师";
const headline = "我把走过的路线画成能带人逛完园区的地图";
const secondNeed = "需要一起在老街做导览测试的伙伴";
const intro = "/api/me/profile";
const summarize = (event) => send(event.host, event.path + "/roster/form/answers");

async function fill(page, title, value) {
  const field = page.getByRole("textbox", { name: title, exact: true });
  await field.fill(value);
  check(
    (await page.locator(".en-walk-page input[type=text]:visible").count()) === 1,
    "报名页一屏出现多个问题",
  );
  await fits(page);
  await click(page, "下一步");
}

async function start(person, event, next = false) {
  const { page, name, contact } = person;
  await visit(page, "/e/" + event.code);
  await click(page, "报名");
  const panel = page.locator(".en-walk-page");
  await panel.getByText(name, { exact: false }).first().waitFor();
  exclude(await panel.innerText(), contact);
  if (next) {
    const text = await panel.innerText();
    check(text.includes(role) && text.includes("地图绘制"), "第二场没有核对上次答卷");
  }
  await click(page, next ? "都对，继续" : "开始");
}

async function submit(person, event, privateValue) {
  const { page } = person;
  await click(page.getByRole("dialog", { name: "报名参加" }), "报名");
  const standing = async () => (await send(event.host, event.path + "/members")).items;
  await until(
    standing,
    (rows) => rows.some((r) => r.user_id === person.id && r.state === "active"),
    "未能正式入场",
  );
  const data = await summarize(event);
  check(data.items.length === 1, "本场答卷重复或未保存");
  const answers = data.items[0].answers;
  check(
    answers.some((row) => row.value === role),
    "主办方没有收到本人填写的身份",
  );
  check(
    answers.some((row) => row.value === privateValue),
    "主办方没有收到专用答案",
  );
  exclude(data, person.contact);
  return answers;
}

async function firstEvent(person, host, marker) {
  const event = await room(host, "巷口地图工作坊", questions());
  await start(person, event);
  await fill(person.page, "现在的身份", role);
  await fill(person.page, "会什么", skills);
  await click(person.page, "返回");
  const field = person.page.getByRole("textbox", { name: "会什么", exact: true });
  check((await field.inputValue()) === skills, "返回后答案丢失");
  await click(person.page, "下一步");
  await fill(person.page, "领取的衣服尺码", marker);
  await submit(person, event, marker);
  await person.page.locator('.mh[data-event-id="' + event.id + '"]').waitFor();
  return event;
}

async function verifyReusable(person, event, marker) {
  const path = event.path + "/roster/form/mine/reusable";
  const mapped = await send(person, path);
  check(mapped.user_id === person.id && mapped.current.role === role, "本人身份没有带出");
  check(mapped.current.skills.length === 2, "报名技能没有按项带出");
  exclude(mapped, marker, person.contact);
  const before = await person.request("/api/match/events/" + event.id + "/discover");
  check(before.status === 403, "未发布就打开了推荐");
}

async function editMapped(person, event, marker) {
  const { page } = person;
  await visit(page, "/chat?event=" + event.id);
  const scope = page.getByRole("region", { name: "之前填过的报名内容" });
  await scope.getByText(role, { exact: false }).first().waitFor();
  const text = await scope.innerText();
  check(text.includes("地图绘制") && text.includes("用户访谈"), "带入身份时丢失技能");
  exclude(text, person.contact, marker);
  await fits(page);
  await button(scope, "修改与权限").first().click();
  const editor = page.getByRole("dialog", { name: "修改画像内容" });
  const field = editor.locator("textarea").last();
  check((await field.inputValue()) === role, "修改的不是本人身份");
  await field.fill(corrected);
  await click(editor, "确认并保存修改");
  await scope.getByText(corrected, { exact: false }).first().waitFor();
  const data = await summarize(event);
  check(
    data.items[0].answers.some((a) => a.value === role),
    "改画像时写回了原始答卷",
  );
  exclude(data, corrected);
  const draft = await send(person, intro + "/draft?event_id=" + event.id);
  exclude(draft, marker, person.contact);
}

async function complete(page) {
  await click(stageOf(page, "welcome"), "接着聊");
  await click(stageOf(page, "sources"), "没有，直接聊");
  await answer(page, "made", "给校园开放日做了三条导览路线");
  await stageOf(page, "part").waitFor();
  await page.reload({ waitUntil: "domcontentloaded" });
  await answer(page, "part", "我负责走查、制图和新手试走");
  await answer(page, "offer", proof.mine);
  const need = stageOf(page, "need");
  await need.getByRole("textbox", { name: "这场想找" }).fill(proof.need);
  await click(need, "保存并继续");
  await click(stageOf(page, "photos"), "先用默认头像");
  const review = stageOf(page, "review");
  await click(review, "补一句介绍");
  await answer(page, "headline", headline);
  await review.getByRole("button", { name: /^都对，/ }).click();
}

async function preview(person, marker) {
  const { page } = person;
  const panel = page.getByRole("region", { name: "预览与发布" });
  const body = panel.locator(".pv-view");
  for (const name of ["简卡", "卡片", "完整画像", "分享版"]) {
    await click(body, name);
    await body.getByText("正在核对可见内容…", { exact: true }).waitFor({ state: "hidden" });
    const text = await body.innerText();
    check(!text.includes("未能核对"), "无法读取当前展示");
    exclude(text, marker);
    if (name !== "分享版") exclude(text, person.contact);
    if (name === "简卡" || name === "分享版") exclude(text, proof.need);
    if (name === "卡片" || name === "完整画像")
      check(text.includes(proof.need), "未展示同场可见需要");
    await fits(page);
  }
  await click(panel, "确认并发布");
  const read = () => send(person, intro + "/first-step");
  await until(read, (value) => value.state === "published", "本人确认后画像仍未发布");
}

async function again(person, host, marker) {
  const event = await room(host, "老街导览交流会", questions(true));
  await start(person, event, true);
  const { page } = person;
  await fill(page, "带电脑吗", "会带");
  await submit(person, event, "会带");
  await page.getByPlaceholder("比如，熟悉上海老街的人").fill(secondNeed);
  await click(page, "保存本场需要");
  await page.locator('.mh[data-event-id="' + event.id + '"]').waitFor();
  const needs = await until(
    () => send(person, needAddress(event)),
    (rows) => JSON.stringify(rows).includes(secondNeed),
    "本场需要未保存",
  );
  exclude(needs, proof.need, marker);
  const pageState = await send(person, intro + "/draft?event_id=" + event.id);
  check(
    pageState.published_no > 0 && JSON.stringify(pageState).includes(corrected),
    "第二场没有沿用本人画像",
  );
  exclude(pageState, proof.need, secondNeed, marker, person.contact);
  check(
    (await person.request("/api/match/events/" + event.id + "/discover")).status === 200,
    "第二场要求重做画像",
  );
}

export async function journey(person, host, progress) {
  const marker = "仅备衣" + token();
  progress("第一场逐屏入场");
  const event = await firstEvent(person, host, marker);
  progress("入场不解锁推荐，原答卷不跟画像改动");
  await verifyReusable(person, event, marker);
  await editMapped(person, event, marker);
  progress("从草稿继续访谈步骤，手动补充本人经历");
  await complete(person.page);
  progress("同一份资料依次预览四档，由本人发布");
  await preview(person, marker);
  progress("第二场只核对已有资料并填新题，沿用发布版");
  await again(person, host, marker);
  return marker;
}
