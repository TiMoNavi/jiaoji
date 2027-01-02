import assert from "node:assert/strict";
import { eventId } from "../fixtures.mjs";
import {
  apply,
  avatar,
  button,
  card,
  cardReason,
  drawer,
  entrances,
  exact,
  firstCard,
  link,
  nextBatch,
  openCards,
  openDrawer,
  query,
  sheet,
  start,
  teamRoute,
  verifyNoPeople,
} from "./discover-controls.mjs";

async function categories(page, state, capture) {
  const before = state.queries.length;
  for (const [name, kind, panel] of [
    ["队伍", "team", "team"],
    ["项目", "project", "board"],
    ["环节", "session", "schedule"],
    ["任务", "task", "tasks"],
  ]) {
    const side = await openDrawer(page);
    await button(side, name).click();
    await apply(page);
    const selected = page.locator(".jd-activity:visible a");
    await selected.waitFor();
    const { activity_id, target_id } = state.cards.find((row) => row.kind === kind);
    const href = `${state.test.event.route}?activity=${activity_id}&target=${target_id}#${panel}`;
    assert.equal(await selected.getAttribute("href"), href);
    assert.equal(query(page).get("kind"), kind);
    if (kind === "project") await capture(page, "projects");
  }
  await button(await openDrawer(page), "全部").click();
  await apply(page);
  await avatar(page).waitFor();
  assert.equal(state.queries.length, before, "同一批切换内容类型不能反复新增曝光");
}

async function interest(page, state, capture) {
  const side = await openDrawer(page);
  const before = state.queries.length;
  for (const title of ["兴趣相同", "已签到"]) {
    const option = button(side, title);
    await option.click();
    assert.equal(await option.getAttribute("aria-pressed"), "true");
  }
  assert.equal(state.queries.length, before);
  await capture(page, "interest-checked");
  await apply(page, true);
  await firstCard(page, state);
  await cardReason(card(page), "你们的共同兴趣");
  assert.equal(state.queries.length, before + 1);
  assert.equal(query(page).get("direction"), "interest");
  assert.equal(query(page).get("checked_in"), "1");
  assert.deepEqual(state.queries.at(-1), {
    direction: "interest",
    checked_in: "1",
    unteamed: null,
    gap: null,
    team: false,
  });
  await capture(page, "interest");
}

async function selectNeed(page, state) {
  const side = await openDrawer(page);
  assert.equal(await button(side, "已签到").getAttribute("aria-pressed"), "true");
  await button(side, "还没组队").click();
  await side.getByLabel("选择推荐方向").selectOption(state.needs.items[0].id);
  await apply(page, true);
  await firstCard(page, state);
  await cardReason(card(page), "你们互补在哪");
  assert.equal(query(page).get("unteamed"), "1");
  assert.deepEqual(state.queries.at(-1), {
    direction: state.needs.items[0].id,
    checked_in: "1",
    unteamed: "1",
    gap: null,
    team: false,
  });
}

async function skip(page, state, capture) {
  const id = state.checks.at(-1);
  const before = state.queries.length;
  await button(page, "先跳过").click();
  await exact(page, "这一批看完了").waitFor();
  await button(page, "去星球找人").waitFor();
  assert.deepEqual(state.reactions, []);
  await capture(page, "skip");
  await button(page, "撤回上一张").click();
  await avatar(page).waitFor();
  assert.equal(state.checks.at(-1), id);
  assert.equal(state.queries.length, before);
  assert.deepEqual(state.reactions, []);
  await page.keyboard.press("ArrowLeft");
  await exact(page, "这一批看完了").waitFor();
  await nextBatch(page, () => button(page, "再换一批").click());
  await exact(page, "这个方向暂时没有合适的结果").waitFor();
  assert.deepEqual(state.reactions, [{ id, reaction: "skip" }]);
}

export async function filters(page, state, capture) {
  await openCards(page, state);
  await categories(page, state, capture);
  await interest(page, state, capture);
  await selectNeed(page, state);
  await skip(page, state, capture);
}

export async function team(page, state, capture) {
  // 先模拟候选人撤权，仍覆盖合法的空结果。恢复授权后不能只因为缺口用词不同而消失。
  state.revoked = true;
  await page.goto(start + teamRoute(state) + "&gap=0");
  await exact(page, "这个方向暂时没有合适的结果").waitFor();
  const back = state.test.event.route + "#team";
  assert.equal(await link(page, "回到组队").getAttribute("href"), back);
  assert.equal(state.queries.at(-1).gap, "0");
  await capture(page, "team-empty");
  state.revoked = false;
  await nextBatch(page, () => button(page, "再换一批").click());
  await firstCard(page, state);
  assert.equal(state.queries.at(-1).gap, "0");
  const side = await openDrawer(page);
  await side.getByLabel("选择队伍缺口").selectOption("1");
  await button(side, "还没组队").click();
  await apply(page, true);
  await firstCard(page, state);
  assert.equal(query(page).get("gap"), "1");
  assert.equal(state.queries.at(-1).gap, "1");
  assert.equal(state.queries.at(-1).unteamed, "1");
  assert.equal(await link(page, "返回组队").getAttribute("href"), back);
  await capture(page, "team");
  await openCards(page, state, "team");
  assert.equal(query(page).get("team"), state.teamId);
  assert.equal(query(page).get("activity"), state.board);
  assert(state.queries.every((item) => item.team));
}

export async function settings(page, state, capture) {
  state.paused = true;
  state.test.event.home.assistants = { people: false, activity: true };
  Object.assign(state.test.event.home.recommend, { via: "discover", action: "discover" });
  await page.goto(start + "discover");
  await page.getByText("暂时无法核对人物推荐设置").waitFor();
  await entrances(page, false);
  assert.equal(await card(page).count(), 0);
  await capture(page, "paused");
  state.paused = false;
  await openDrawer(page);
  await nextBatch(page, () => button(drawer(page), "换一批").click());
  await firstCard(page, state);
  const panel = await openDrawer(page);
  const toggle = sheet(page).getByRole("checkbox");
  const limit = sheet(page).getByRole("combobox");
  await button(panel, "免打扰和次数").click();
  await toggle.check();
  await limit.selectOption("2");
  await button(sheet(page), "保存设置").click();
  await sheet(page).waitFor({ state: "hidden" });
  await button(panel, "免打扰和次数").click();
  await toggle.waitFor();
  assert(await toggle.isChecked());
  assert.equal(await limit.inputValue(), "2");
  await capture(page, "privacy");
}

export async function withdrawal(page, state, capture) {
  await openCards(page, state);
  state.revoked = true;
  await card(page).locator(".jd-reason").click();
  await page.getByText("这条推荐已失效").waitFor();
  assert(state.failures.includes(404));
  assert.equal(await page.locator(".jd-summary,dialog[open]").count(), 0);
  assert.doesNotMatch(await page.locator(".jd").innerText(), /林禾|标出容易走错的路口/);
  await capture(page, "revoked");
  await verifyNoPeople(page, state);
}

async function withdrawOwn(page, state, via) {
  await openCards(page, state, via);
  const before = state.queries.length;
  const { home } = state.test.event;
  home.profile.state = "draft";
  home.recommend.state = "locked";
  home.assistants.people = false;
  await page.evaluate(() => window.dispatchEvent(new Event("jiaoji-account")));
  await exact(page, "先发布画像，再用推荐").waitFor();
  assert.equal(state.queries.length, before);
  assert.equal(await page.locator(".jd-face,dialog[open]").count(), 0);
  assert.doesNotMatch(await page.locator(".jd").innerText(), /林禾|标出容易走错的路口/);
  await entrances(page, false);
  const expected = "/chat?from=find&event=" + eventId + "&via=" + via;
  assert.equal(await link(page, "继续做画像").getAttribute("href"), expected);
}
export async function withdrawDiscover(page, state) {
  await withdrawOwn(page, state, "discover&direction=interest&checked_in=1");
}
export async function withdrawTeam(page, state) {
  await withdrawOwn(page, state, teamRoute(state) + "&gap=1&unteamed=1");
}
