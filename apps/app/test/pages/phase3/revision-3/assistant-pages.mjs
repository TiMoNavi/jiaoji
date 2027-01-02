import assert from "node:assert/strict";
import { shot } from "../capture.mjs";
import { assertDisplayable } from "../meeting-evidence.mjs";
import { button, click, link, pause, show } from "../scenes/browser.mjs";
import { site } from "../scenes/stage.mjs";

const exact = (scope, text) => scope.getByText(text, { exact: true });
const chat = (page) => page.locator(".tp-chat:visible");
const board = (page, index) => page.locator("section.pp-skills").nth(index);
const input = (page) => page.getByLabel("输入框", { exact: true }).filter({ visible: true });

async function save(page, folder, name) {
  const text = await page.locator("body").innerText();
  assertDisplayable(text);
  assert(!/二维码|@|\d{8}|amber/iu.test(text));
  assert.equal(
    await page.locator('.mail-channels,.jj-friend-channels,img[alt*="二维码"]').count(),
    0,
  );
  await shot(page, folder, "assistant-" + name);
}

async function checkQuotes(dialog, row, people) {
  const items = dialog.locator("ol li");
  const witnesses = people.filter((p) => row.evidence.some((e) => e.person_id === p.id));
  assert.equal(await items.count(), witnesses.length);
  for (const [i, person] of witnesses.entries()) {
    const item = items.nth(i);
    const entries = row.evidence.filter((e) => e.person_id === person.id);
    assert.equal(await item.locator("b").innerText(), person.name);
    assert.deepEqual(
      await item.locator("blockquote").allInnerTexts(),
      entries.map((e) => e.quote),
    );
    const source = entries.map(
      (e) => (e.kind === "practice" ? "做过的事" : "本人自述") + " · " + e.source,
    );
    assert.deepEqual(await item.locator("p").allInnerTexts(), source);
  }
}

async function openRow(scope, index, position, saveProof = false) {
  const { page, state, folder, wait } = scope;
  const chart = state.source.charts[index];
  const row = chart.rows[position];
  const item = board(page, index).locator(".pp-skills-rows button").nth(position);
  assert.equal(await item.locator("b").innerText(), row.skill);
  const seen = state.reads[index];
  await click(item);
  const dialog = page.getByRole("dialog", { name: row.skill + "的依据", exact: true });
  await dialog.waitFor();
  assert(state.reads[index] > seen, "展开必须重新核对当前可见的原话");
  await checkQuotes(dialog, row, chart.people);
  if (saveProof) {
    await pause(page, wait);
    await save(page, folder, chart.kind + "-quotes");
  }
  await click(button(dialog, "关闭原话"));
  await dialog.waitFor({ state: "hidden" });
}

async function countMarks(item, expected) {
  if (!expected.length) {
    assert.equal(await item.innerText(), "没写");
    return;
  }
  const kinds = await item.locator("i").evaluateAll((nodes) => nodes.map((n) => n.dataset.fact));
  assert.deepEqual(
    kinds,
    expected.map((e) => e.kind),
  );
}

async function verifyChart(section, data) {
  const entries = section.locator(".pp-skills-rows button");
  assert.equal(await entries.count(), data.rows.length);
  for (const [position, row] of data.rows.entries()) {
    const item = entries.nth(position);
    assert.equal(await item.locator("b").innerText(), row.skill);
    if (data.kind === "pair") {
      for (const [i, person] of data.people.entries()) {
        const mark = item.locator(".pp-skills-pair > span").nth(i);
        await countMarks(
          mark,
          row.evidence.filter((e) => e.person_id === person.id),
        );
      }
    } else {
      const count = await item.locator(".pp-skills-count").innerText();
      assert.equal(count, row.count + (data.kind === "event" ? " 人" : " 条"));
      if (data.kind === "person") await countMarks(item.locator(".pp-skills-marks"), row.evidence);
    }
  }
  assert(!/不会|总分|排名/u.test(await section.innerText()));
}

async function submit(scope, number) {
  const { page, state, wait } = scope;
  const { question, reply } = state.source.rows[number];
  const field = input(page);
  await click(field);
  await field.pressSequentially(question, { delay: wait > 200 ? 58 : 1 });
  await pause(page, wait / 2);
  await click(button(page, "发送").filter({ visible: true }));
  const response = exact(chat(page), reply).last();
  await response.waitFor();
  assert.equal(state.sent, number + 1);
  await pause(page, wait);
  return response;
}

async function draw(scope, index) {
  const { page, state, folder, wait } = scope;
  const chart = state.source.charts[index];
  await submit(scope, index + 2);
  const section = board(page, index);
  await section.locator(".pp-skills-rows").waitFor();
  await verifyChart(section, chart);
  await show(page, section, wait);
  await save(page, folder, chart.kind);
  const position = chart.rows.findIndex((row) => row.count > 1);
  await openRow(scope, index, Math.max(0, position), true);
}

async function person(scope) {
  const { page, state, folder, wait } = scope;
  const reply = await submit(scope, 1);
  const card = chat(page).locator(".pp-open-profile").first();
  await show(page, card, wait);
  assert((await card.innerText()).includes(state.source.people[0].name));
  assert((await card.innerText()).includes("天使投资人"));
  const box = await card.boundingBox();
  assert(box && Math.abs(box.height - (box.width * 9) / 16) < 0.5);
  assert.equal(await card.locator("button,.pp-reason,.pp-note-label").count(), 0);
  assert(!(await card.innerText()).includes("想认识"));
  await save(page, folder, "found");
  await show(page, reply, wait / 2);
}

export async function goHome(scope) {
  const { page, state } = scope;
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(site + state.event.route);
  const entrance = page.locator(".mh-profile + .mh-find").filter({ hasText: "活动助手" });
  await show(page, entrance, 200);
  if (state.published) {
    const { pitch } = state.source;
    const session = page.locator("li.mh-row").filter({ hasText: pitch.title });
    await session.waitFor();
    const time = session.locator("time");
    assert.equal(await time.getAttribute("datetime"), pitch.starts_at);
    assert.equal(await time.innerText(), "15:00");
    assert.equal(await session.locator("p").innerText(), pitch.track + " · " + pitch.location);
  }
  return entrance;
}

export async function ask(scope, entrance) {
  const { page, state, folder, wait } = scope;
  await pause(page, wait);
  await click(entrance);
  if (state.published) {
    await page.locator('.find-planet[data-ready="true"]').waitFor();
    assert.equal(await page.locator(".find-star").count(), state.source.planet.items.length);
    await pause(page, wait);
    await save(page, folder, "planet");
  } else {
    await link(page, "去做画像").waitFor();
    assert.equal(await page.locator(".find-planet").count(), 0);
  }
  const answer = await submit(scope, 0);
  await show(page, answer, wait);
  await save(page, folder, state.published ? "schedule" : "before");
  if (!state.published) {
    assert(!state.calls.some((c) => c.path.startsWith("/match/")));
    assert.equal(await link(page, "去做画像").count(), 1);
    return;
  }
  await person(scope);
  for (const i of [0, 1, 2]) await draw(scope, i);
  assert.equal(await chat(page).locator('.tp-msg[data-from="me"]').count(), 5);
  await pause(page, wait);
}

// 录屏每种图选一项展示，录制后逐行点完核对，最后再打开第一位的同场完整画像。
export async function reviewEveryRow(scope) {
  const { page, state, folder } = scope;
  for (const [i, chart] of state.source.charts.entries()) {
    for (const pos of chart.rows.keys()) await openRow(scope, i, pos);
  }
  await click(chat(page).locator(".pp-open-profile").first());
  const dialog = page.getByRole("dialog", { name: "木槿的完整画像", exact: true });
  await button(dialog, "想认识").waitFor();
  await dialog.getByText("社区商店", { exact: true }).first().waitFor();
  assert(state.opened.has(state.source.people[0].id));
  await pause(page, 650);
  await save(page, folder, "manual");
}
