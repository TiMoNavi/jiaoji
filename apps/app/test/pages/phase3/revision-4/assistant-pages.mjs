import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { shot } from "../capture.mjs";
import { assertDisplayable } from "../meeting-evidence.mjs";
import { button, click, pause, show } from "../scenes/browser.mjs";
import { site } from "../scenes/stage.mjs";
import { verifyAccess } from "./assistant-session.mjs";

const chat = (page) => page.locator(".tp-chat:visible");
const board = (page, index) => chat(page).locator("section.pp-skills").nth(index);
const exact = (scope, text) => scope.getByText(text, { exact: true });
const highlights = [
  [
    ["木工", "wood"],
    ["手绘", "drawing"],
  ],
  [["产品设计", "design"]],
  [
    ["木工", "wood"],
    ["手绘", "drawing"],
  ],
];

async function save({ page, folder }, name) {
  const text = await page.locator("body").innerText();
  assertDisplayable(text);
  assert(!/二维码|@|\d{8}|amber|工具已完成|match\.find|ui\.show_|暂时无法核对/iu.test(text));
  const hidden = '.mail-channels,.jj-friend-channels,img[alt*="二维码"]';
  assert((await page.locator(hidden).count()) === 0);
  await shot(page, folder, "assistant-" + name);
}

// 元素存在甚至 Playwright 判定可见，也可能只有一行文字在聊天窗口内。
async function readable(locator) {
  const ok = await locator.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    const clip = node.closest(".tp-scroll").getBoundingClientRect();
    const visible =
      rect.left >= 0 &&
      rect.right <= innerWidth + 1 &&
      rect.top >= Math.max(0, clip.top) - 1 &&
      rect.bottom <= Math.min(innerHeight, clip.bottom) + 1;
    return (
      visible &&
      node.scrollWidth <= node.clientWidth + 1 &&
      node.scrollHeight <= node.clientHeight + 1
    );
  });
  assert(ok, "结论或卡片没有完整显示");
}

async function submit({ page, state, wait, recording }, index) {
  const { question, reply } = state.source.rows[index];
  const field = page.getByLabel("输入框", { exact: true }).filter({ visible: true });
  await click(field);
  await field.pressSequentially(question, { delay: recording ? 65 : 1 });
  await pause(page, wait / 2);
  const start = state.calls.length;
  await click(button(page, "发送").filter({ visible: true }));
  const answer = exact(chat(page), reply);
  await answer.waitFor();
  verifyAccess(state, start, index);
  await pause(page, wait);
  assert((await exact(chat(page), question).count()) === 1);
  assert((await chat(page).locator(".ui-tclc").count()) === 1);
  return answer;
}

async function person(scope) {
  const { page, state, wait } = scope;
  const answer = await submit(scope, 0);
  const card = chat(page).locator(".pp-open-profile");
  const tool = chat(page).locator('.ui-tclc[data-status="success"] code.ui-tclc__name');
  const summary = state.source.rows[0].events.find((e) => e.type === "tool.finished").data.summary;
  assert(summary === "查了本场人选" && (await tool.innerText()) === summary);
  const text = await card.innerText();
  assert(text.includes(state.source.found.name) && text.includes(state.source.found.tagline));
  assert((await card.locator("button,.pp-reason,.pp-note-label").count()) === 0);
  await show(page, card, wait);
  const box = await card.boundingBox();
  assert(box && Math.abs(box.height - (box.width * 9) / 16) < 0.5);
  await readable(card);
  await readable(answer);
  await save(scope, "found");
}

async function marks(item, expected) {
  if (!expected.length) {
    assert((await item.innerText()) === "没写");
    return;
  }
  const shown = await item.locator("i").evaluateAll((nodes) => nodes.map((n) => n.dataset.fact));
  assert(
    isDeepStrictEqual(
      shown,
      expected.map((e) => e.kind),
    ),
  );
}

async function checkCount(item, chart, row) {
  if (chart.kind === "pair") {
    for (const [i, person] of chart.people.entries()) {
      const column = item.locator(".pp-skills-pair > span").nth(i);
      await marks(
        column,
        row.evidence.filter((e) => e.person_id === person.id),
      );
    }
    return;
  }
  const count = await item.locator(".pp-skills-count").innerText();
  assert(count === row.count + (chart.kind === "event" ? " 人" : " 条"));
  if (chart.kind === "person") return marks(item.locator(".pp-skills-marks"), row.evidence);
  const actual = await item
    .locator(".pp-skills-track")
    .evaluate(
      (node) =>
        node.firstElementChild.getBoundingClientRect().width / node.getBoundingClientRect().width,
    );
  const max = Math.max(...chart.rows.map((r) => r.count));
  assert(Math.abs(actual - row.count / max) < 0.01);
}

async function verifyChart(section, chart) {
  const items = section.locator(".pp-skills-rows button");
  await items.first().waitFor();
  assert((await items.count()) === chart.rows.length);
  for (const [i, row] of chart.rows.entries()) {
    const item = items.nth(i);
    assert((await item.locator("b").innerText()) === row.skill);
    await checkCount(item, chart, row);
  }
  if (chart.kind === "pair") {
    const labels = await section.locator(".pp-skills-names span").allInnerTexts();
    assert(isDeepStrictEqual(labels, ["你", "能力", chart.people[1].name]));
  }
  assert(!/不会|总分|排名/u.test(await section.innerText()));
}

async function verifyDialog(dialog, row, people) {
  const items = dialog.locator("ol li");
  const witnesses = people.filter((p) => row.evidence.some((e) => e.person_id === p.id));
  assert((await items.count()) === witnesses.length);
  for (const [i, person] of witnesses.entries()) {
    const item = items.nth(i);
    const entries = row.evidence.filter((e) => e.person_id === person.id);
    assert((await item.locator("b").innerText()) === person.name);
    const quotes = await item.locator("blockquote").allInnerTexts();
    assert(
      isDeepStrictEqual(
        quotes,
        entries.map((e) => e.quote),
      ),
    );
    const labels = entries.map(
      (e) => (e.kind === "practice" ? "做过的事" : "本人自述") + " · " + e.source,
    );
    assert(isDeepStrictEqual(await item.locator("p").allInnerTexts(), labels));
  }
}

async function checkRow(scope, index, row, name) {
  const { page, state, wait } = scope;
  const chart = state.source.charts[index];
  const item = board(page, index).locator(".pp-skills-rows button").nth(chart.rows.indexOf(row));
  if (name) await show(page, item, wait / 2, "nearest");
  const seen = state.reads[index];
  await click(item);
  const dialog = page.getByRole("dialog", { name: row.skill + "的依据", exact: true });
  await dialog.waitFor();
  assert(state.reads[index] > seen, "点开原话时没有重新复核资料");
  await verifyDialog(dialog, row, chart.people);
  if (name) {
    await pause(page, wait);
    await save(scope, chart.kind + "-" + name + "-quotes");
  }
  await click(button(dialog, "关闭原话"));
  await dialog.waitFor({ state: "hidden" });
  await exact(chat(page), state.source.rows[index + 1].reply).waitFor();
}

async function chartAndReply(scope, index) {
  const { page, state, wait } = scope;
  const chart = state.source.charts[index];
  const answer = await submit(scope, index + 1);
  const section = board(page, index);
  await verifyChart(section, chart);
  const linked = section.locator("..").locator("p.tp-say");
  assert((await linked.innerText()) === state.source.rows[index + 1].reply);
  await show(page, section, wait, "start");
  await save(scope, chart.kind + "-chart");
  await show(page, answer, wait, "center");
  await readable(answer);
  await save(scope, chart.kind);
  for (const [skill, name] of highlights[index]) {
    const row = chart.rows.find((r) => r.skill === skill);
    await checkRow(scope, index, row, name);
  }
  await show(page, answer, wait / 2);
}

export async function entrance({ page, state }) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(site + state.event.route);
  const link = page.locator(".mh-profile + .mh-find").filter({ hasText: "活动助手" });
  await show(page, link, 300);
  return link;
}

export async function walk(scope, link) {
  const { page, state, wait } = scope;
  await pause(page, wait);
  await click(link);
  await page.locator('.find-planet[data-ready="true"]').waitFor();
  assert((await page.locator(".find-star").count()) === state.source.planet.items.length);
  await pause(page, wait);
  await person(scope);
  for (const index of state.source.charts.keys()) await chartAndReply(scope, index);
  const own = chat(page).locator('.tp-msg[data-from="me"] p');
  assert(
    isDeepStrictEqual(
      await own.allInnerTexts(),
      state.source.rows.map((r) => r.question),
    ),
  );
  await pause(page, wait);
}

// 录屏展示回答直接引用的几行，其余逐行核对，重新点开过的行也必须重新请求。
export async function reviewEveryRow(scope) {
  for (const [index, chart] of scope.state.source.charts.entries()) {
    for (const row of chart.rows) await checkRow(scope, index, row);
  }
}
