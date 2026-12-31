// node --import tsx apps/app/test/pages/phase3/allow-reapply.mjs <仓库外目录> [390|1440|both]
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { EventMember, MemberAction, MyEvents } from "@jiaoji/schema";
import { members } from "../fixtures.mjs";
import { managementCase } from "./management-fixtures.mjs";
import { openFixtures, origin } from "./backend.mjs";
import { outputFolder, reviewPage, shot, viewports } from "./capture.mjs";

const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const first = "原野";
const second = "小海";

async function forum() {
  const state = await managementCase("forum");
  const { test, event, plan, base } = state;
  event.status = "published";
  event.code = "RVR826";
  plan.current_phase = plan.phases[0].id;
  plan.next_at = plan.phases[0].until;
  const removed = [first, second].map((display_name, index) =>
    EventMember.parse({
      ...members[index],
      display_name,
      state: "removed",
    }),
  );
  const collection = base + "/members";
  test.member[collection] = { items: removed };
  const row = { ...event, ...event.info, role: "organizer", state: "active" };
  test.member["/api/events"] = MyEvents.parse({ organized: [row], joined: [] });
  test.member[base + "/roster/form"] = {
    form: {
      event_id: event.id,
      enabled: true,
      version: 1,
      questions: [
        { id: "topic", kind: "short_text", label: "想参加哪个主题", required: true, active: true },
      ],
    },
  };
  return { test, event, collection, removed, actions: [] };
}

async function reply(state, route) {
  const request = route.request();
  if (request.method() === "GET") return route.fallback();
  assert.equal(request.method(), "PATCH");
  const path = new URL(request.url()).pathname;
  const row = state.removed.find((member) => state.collection + "/" + member.user_id === path);
  assert.equal(row?.state, "removed");
  const action = MemberAction.parse(request.postDataJSON().action);
  assert.deepEqual(
    request.postDataJSON(),
    action === "approve" ? { action, expected_state: "removed" } : { action },
  );
  state.actions.push(action);
  if (row.display_name === first && action === "approve") {
    const error = {
      code: "conflict",
      message: "请先由参加者补齐必答题",
      details: { registration_required: true },
    };
    return route.fulfill({ status: 409, json: { error } });
  }
  assert.equal(action, row.display_name === first ? "allow_reapply" : "approve");
  row.state = action === "approve" ? "active" : "left";
  if (row.state === "active") state.event.member_count++;
  state.test.member[state.collection] = {
    items: state.removed.filter((member) => member.state !== "left"),
  };
  return route.fulfill({ status: 204 });
}

async function confirmAgain(firstRow, section, page, picture) {
  await button(firstRow, "放回来").click();
  await section
    .getByRole("alert")
    .filter({ hasText: /必答题.*允许重新报名/ })
    .waitFor();
  await picture("blocked");
  await button(firstRow, "允许重新报名").click();
  await button(firstRow, "取消").click();
  await button(firstRow, "允许重新报名").click();
  await firstRow.getByText(/不会直接入场或恢复职责/).waitFor();
  await picture("confirm");
  const confirm = button(firstRow, "确认允许重新报名");
  await confirm.focus();
  await page.keyboard.press("Enter");
  await firstRow.waitFor({ state: "detached" });
  await section
    .getByRole("status")
    .filter({ hasText: /已允许重新报名/ })
    .waitFor();
  await picture("done");
}

async function exercise(page, state, folder) {
  const section = page.locator("#event-members");
  const row = (text) => section.locator("tbody tr").filter({ hasText: text });
  const picture = async (name) => {
    await section.scrollIntoViewIfNeeded();
    assert(await section.evaluate((node) => node.scrollWidth <= node.clientWidth + 1));
    await shot(page, folder, "allow-reapply-" + name);
  };
  await page.goto(origin + "/organizer/" + state.event.id + "#event-members");
  await section.getByRole("button", { name: /^已移出/ }).click();
  await confirmAgain(row(first), section, page, picture);
  assert.deepEqual(state.actions, ["approve", "allow_reapply"]);
  await button(row(second), "放回来").click();
  await section.getByText("还没有移出过人。").waitFor();
  await section.getByRole("button", { name: /^已报名/ }).click();
  await row(second).waitFor();
  assert.equal(await row(first).count(), 0);
  assert.deepEqual(state.actions, ["approve", "allow_reapply", "approve"]);
}

// 只过滤本次缺答所对应资源的一次 409。其余网络和页面错误照常失败。
function expectedConflict(page, errors, state) {
  const target = origin + state.collection + "/" + state.removed[0].user_id;
  let allowed = true;
  page.on("console", (message) => {
    if (!allowed || message.type() !== "error" || message.location().url !== target) return;
    if (!/^Failed to load resource: .*\b409\b/.test(message.text())) return;
    const index = errors.indexOf("控制台错误 " + message.text().slice(0, 120));
    if (index !== -1) {
      errors.splice(index, 1);
      allowed = false;
    }
  });
}

export async function reviewReapply(browser, fixtures, viewport, folder) {
  const state = await forum();
  fixtures.use(state.test);
  const { page, errors } = await reviewPage(browser, viewport, {
    signed: true,
    when: state.test.event.home.as_of,
  });
  expectedConflict(page, errors, state);
  let failure;
  try {
    await page.route(origin + "/api/**", async (route) => {
      try {
        await reply(state, route);
      } catch (error) {
        failure ??= error;
        await route.abort();
      }
    });
    await exercise(page, state, folder);
    if (failure) throw failure;
    const calls = state.test.requests;
    assert(calls.some((item) => item.signed && item.path === state.collection));
    assert.deepEqual(
      calls.filter((item) => item.status >= 400),
      [],
    );
    assert.deepEqual(errors, []);
  } catch (error) {
    throw failure ?? error;
  } finally {
    await page.close();
  }
}

async function run() {
  const [directory, width = "both"] = process.argv.slice(2);
  assert(["390", "1440", "both"].includes(width));
  const folder = await outputFolder(directory);
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
  try {
    const fixtures = await openFixtures(browser);
    try {
      for (const viewport of viewports) {
        if (width !== "both" && String(viewport.width) !== width) continue;
        await reviewReapply(browser, fixtures, viewport, folder);
        console.info("重新报名和直接放回已核对", viewport.width);
      }
    } finally {
      fixtures.close();
    }
  } finally {
    await browser.close();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await run();
