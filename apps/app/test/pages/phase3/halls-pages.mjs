// node --import tsx apps/app/test/pages/phase3/halls-pages.mjs <仓库外目录> [390|1440|both]
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ActivityAction,
  CheckinConfig,
  EventReport,
  MemberHome,
  ScheduleConfig,
} from "@jiaoji/schema";
import { chromium } from "playwright";
import { openFixtures } from "./backend.mjs";
import { outputFolder, shot, viewports } from "./capture.mjs";
import { button, film, manage } from "./scenes/browser.mjs";
import { accounts, eventPath, getPageData, key, manageUrl, site } from "./scenes/stage.mjs";
import { checkinCode } from "./scenes/scan.mjs";
import { adminCase, root } from "./admin-fixtures.mjs";
import { people, scanToken } from "./admin-actions.mjs";
import { personRow, save } from "./admin-interactions.mjs";

const titles = ["签到", "签到 2", "签到汇总"];
const sessions = [
  { track: "甲场", title: "手绘图谱", location: "东厅" },
  { track: "乙场", title: "纸桥工作坊", location: "西厅" },
];
const labels = sessions.map((item) => [item.track, item.title, item.location].join(" · "));
const mine = "E8F2-09C7";
const name = accounts.member.display_name;
const roster = people.map((person, index) => ({
  ...person,
  display_name: person.user_id === accounts.judge.id ? name : person.display_name,
  checkin_ref:
    person.user_id === accounts.member.id ? mine : ["3412-BA78", "ABCD-1245", "55E0-4321"][index],
}));

function configure(state) {
  const { agenda, checkin, list } = state.boards;
  const [point] = agenda.config.items;
  agenda.config = ScheduleConfig.parse({
    items: sessions.map((session, i) => ({ ...point, ...session, id: key(70 + i) })),
  });
  const west = { ...checkin, id: key(72) };
  state.gates = [checkin, west];
  state.gate = checkin;
  state.gates.forEach((item, index) => {
    item.title = "签到";
    item.links = { sessions: agenda.id };
    item.config = CheckinConfig.parse({ ...item.config, item_id: agenda.config.items[index].id });
    item.data = {
      checked_in_at: null,
      present: [],
      expected: roster.length,
      session_label: labels[index],
    };
  });
  west.data.present.push({
    user_id: accounts.judge.id,
    at: state.event.home.as_of,
    by: "scan",
    source: "scan",
  });
  list.items.splice(list.items.indexOf(checkin) + 1, 0, west);
}

function summary({ gates }) {
  const rows = gates.flatMap((item) => item.data.present);
  const count = new Set(rows.map((row) => row.user_id)).size;
  const sections = gates.map((item, index) => ({
    title: titles[index],
    metrics: [
      { label: "已签到", value: item.data.present.length + " / " + roster.length },
      { label: "会场与环节", value: labels[index] },
    ],
  }));
  sections.push({
    title: "签到汇总",
    metrics: [
      { label: "总签到人次", value: String(rows.length) },
      { label: "到场人数（去重）", value: String(count) },
    ],
  });
  return EventReport.parse({ sections, tables: titles });
}

function csv(state, table) {
  const lines = [];
  if (table === "签到汇总") {
    lines.push(["明细文件", "会场与环节", "签到人次", "到场人数（去重）"]);
    state.gates.forEach((gate, i) => {
      const count = String(gate.data.present.length);
      lines.push([titles[i] + ".csv", labels[i], count, count]);
    });
    lines.push([
      "",
      "所有签到合计",
      ...summary(state)
        .sections.at(-1)
        .metrics.map((m) => m.value),
    ]);
  } else {
    const gate = state.gates[titles.indexOf(table)];
    assert(gate);
    lines.push(["姓名", "签到时间", "方式", "到场状态", "班级", "报名答卷"]);
    for (const person of roster) {
      const row = gate.data.present.find((r) => r.user_id === person.user_id);
      const method = !row ? "" : row.source === "staff" ? "工作人员补签" : "扫码";
      lines.push([person.display_name, row?.at ?? "", method, row ? "已签到" : "未签到", "", ""]);
    }
  }
  return {
    contentType: "text/csv; charset=utf-8",
    body: lines.map((cells) => '"' + cells.join('","') + '"').join("\r\n"),
  };
}

function mark(state, call, west) {
  assert.equal(call.role, "leader");
  const { action, input } = ActivityAction.parse(call.body);
  assert.equal(action, "mark");
  const user_id = accounts.member.id;
  assert.deepEqual(input, { user_id, present: true, checkin_ref: mine });
  assert(!west.data.present.some((entry) => entry.user_id === user_id));
  west.data.present.push({ user_id, at: state.event.home.as_of, by: "organizer", source: "staff" });
  state.changes.push({ role: call.role, kind: west.kind, change: action });
  return { json: west };
}

// 带分场编号的直达链接必须在当次首页有对应入口，不能借另一场的签到入口进入。
function memberHome(state) {
  const home = state.event.home;
  const slots = home.slots.flatMap((slot) => {
    if (slot.instance_id !== state.gates[0].id) return [slot];
    return state.gates.map((gate, index) => {
      const checked = gate.data.present.some((row) => row.user_id === accounts.member.id);
      const status = checked ? "completed" : "available";
      const activity = {
        ...slot.activity,
        activity_id: gate.id,
        title: gate.title,
        schedule_id: gate.links.sessions,
        item_id: gate.config.item_id,
        checked_in: checked,
        actions: checked ? ["view"] : ["view", "scan"],
        status,
      };
      const detail = checked ? "已签到" : "扫码签到";
      return { ...slot, instance_id: gate.id, label: labels[index], status, detail, activity };
    });
  });
  return MemberHome.parse({ ...home, slots });
}

function replies(state, call) {
  const { path, method, role, url } = call;
  if (role === "member" && method === "GET" && path === eventPath + "/home")
    return { json: memberHome(state) };
  const [east, west] = state.gates;
  const report = "/reports" + eventPath;
  if (path === report || path === report + "/export") {
    assert.equal(role, "host");
    assert.equal(method, "GET");
    return path === report ? { json: summary(state) } : csv(state, url.searchParams.get("table"));
  }
  if (role === "host" && path === eventPath + "/members") {
    const json = getPageData(state, role, path);
    json.items.find((p) => p.user_id === accounts.judge.id).display_name = name;
    return { json };
  }
  if (path === root + "/" + west.id + "/actions") return mark(state, call, west);
  if (path === root + "/" + west.id + "/code") {
    assert.equal(role, "leader");
    return { json: { token: scanToken, refresh_in: 60 } };
  }
  if (path === root + "/" + west.id + "/people") {
    assert.equal(role, "leader");
    return { json: { self_id: accounts.leader.id, items: roster } };
  }
  if (path === root + "/" + east.id + "/people") assert.fail("只投屏时不应调取成员名单");
}

function personal(state, result, call) {
  if (!result || call.role !== "member") return result;
  const items = call.path === root ? result.json.items : [result.json];
  for (const item of items) {
    const gate = state.gates.find((candidate) => candidate.id === item.id);
    if (!gate) continue;
    const own = gate.data.present.find((row) => row.user_id === accounts.member.id);
    item.data = {
      checked_in_at: own?.at ?? null,
      source: own?.source ?? null,
      session_label: gate.data.session_label,
      checkin_ref: mine,
    };
  }
  return result;
}

export async function hallsCase() {
  const state = await adminCase();
  configure(state);
  const base = state.respond;
  state.respond = (call) => replies(state, call) ?? personal(state, base(call), call);
  return state;
}

async function capture(ctx, page, target, label) {
  await page.bringToFront();
  await target.waitFor();
  await target.evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
  const text = await target.innerText();
  assert(!/[0-9a-f]{8}-[0-9a-f]{4}-|127\.0\.0\.1|localhost|学号|报名答卷/i.test(text));
  const overflow = await target.evaluate((node) => node.scrollWidth > node.clientWidth + 1);
  assert(!overflow, label + " 横向溢出");
  ctx.images.push(await shot(page, ctx.folder, "halls-" + label));
}

async function screen(page, state, gate) {
  await page.goto(manageUrl + "/checkin/" + gate.id + "?code=" + state.event.member.code);
  const qr = page.getByRole("img", { name: "签到二维码" });
  await qr.waitFor();
  const text = await page.locator(".ec-projection").innerText();
  assert(text.includes(gate.data.session_label));
  for (const person of roster) {
    assert(!text.includes(person.display_name));
    assert(!text.includes(person.checkin_ref));
  }
  return qr;
}

async function scan(ctx, staff, member) {
  const { state } = ctx;
  const [east] = state.gates;
  const qr = await screen(staff, state, east);
  const address = await checkinCode(qr, {
    event: state.event.home.event_id,
    activity: east.id,
    t: scanToken,
    code: state.event.member.code,
  });
  await member.goto(address);
  const receipt = member.locator('.jr-scene[data-page="true"]');
  const success = receipt.getByRole("heading", { name: "签到成功", level: 1 });
  await success.waitFor();
  assert((await receipt.innerText()).includes(labels[0]));
  assert.equal(await receipt.locator(".jr-reference").innerText(), mine);
  await capture(ctx, member, receipt, "scan");
  await member.reload();
  await success.waitFor();
  assert.equal(east.data.present.length, 1);
}

async function memberView(ctx, page) {
  const { event, gates } = ctx.state;
  await page.goto(site + event.route + "?activity=" + gates[1].id + "#checkin");
  const area = page.locator(".ac-member");
  const select = area.locator(".ac-picker select");
  await area.getByText("我的核对号 " + mine, { exact: true }).waitFor();
  assert.equal(await select.inputValue(), gates[1].id);
  const options = await select.locator("option").allTextContents();
  assert.equal(options.length, 2);
  labels.forEach((label, index) => assert(options[index].includes(label)));
  await select.selectOption(gates[0].id);
  await area.getByText("手绘图谱", { exact: true }).waitFor();
  await select.selectOption(gates[1].id);
  await button(area, "刷新签到状态").click();
  await area.getByText("纸桥工作坊", { exact: true }).waitFor();
  assert(!(await area.innerText()).includes("ABCD-1245"));
  await capture(ctx, page, area, "mine");
}

async function staffView(ctx, page) {
  const { state } = ctx;
  await screen(page, state, state.gates[1]);
  await button(page, "打开工作人员工作台").click();
  const desk = page.locator(".ec-desk");
  const search = desk.getByLabel("按名字或核对号查找");
  await search.fill(name);
  const rows = personRow(desk, name);
  await personRow(desk, mine).waitFor();
  assert.equal(await rows.count(), 2);
  assert((await desk.innerText()).includes("不能验证身份"));
  await capture(ctx, page, desk, "desk");
  await search.fill("e8f2 09c7");
  assert.equal(await rows.count(), 1);
  await save(
    { state, page },
    button(rows, "补签"),
    /乙场 · 纸桥工作坊 · 西厅[\s\S]*林禾 · 核对号 E8F2-09C7.*补签/,
  );
  await personRow(desk, mine)
    .getByText(/工作人员补签/)
    .waitFor();
  assert.equal(state.gates[1].data.present.length, 2);
}

async function reports(ctx, page) {
  await manage(page, "#event-report");
  const panel = page.locator("#event-report");
  await button(panel, "导出签到汇总").waitFor();
  const cards = panel.locator(".org-report");
  const totals = cards.locator("section").filter({ hasText: "签到汇总" });
  assert.deepEqual(await totals.locator("dd").allTextContents(), ["3", "2"]);
  const text = await panel.innerText();
  labels.forEach((value, i) => assert(text.includes(value + " · " + titles[i] + ".csv")));
  assert(!text.includes(name) && !text.includes(mine));
  await capture(ctx, page, cards, "report");
  for (const title of titles) {
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      button(panel, "导出" + title).click(),
    ]);
    assert.equal(file.suggestedFilename(), title + ".csv");
    const contents = await readFile(await file.path(), "utf8");
    assert.equal(contents, csv(ctx.state, title).body);
    for (const person of roster) assert(!contents.includes(person.checkin_ref));
    if (title === "签到汇总")
      assert(!contents.includes(name) && contents.includes('"所有签到合计","3","2"'));
  }
}

export async function reviewHalls(browser, fixtures, viewport, folder) {
  const state = await hallsCase();
  const images = [];
  const ctx = { state, folder, images };
  await film(
    { browser, fixtures, viewport, folder, state },
    {
      name: "halls",
      async play({ open }) {
        const staff = await open("leader");
        const member = await open("member");
        await scan(ctx, staff, member);
        await memberView(ctx, member);
        await staffView(ctx, staff);
        await reports(ctx, await open("host"));
      },
    },
  );
  assert.equal(images.length, 4);
  return {
    source: "本机产品路由，虚构同名成员、两处签到和模拟接口。统计与 CSV 由样例生成。",
    viewport,
    images,
    visits: 3,
    people: 2,
  };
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
        const report = await reviewHalls(browser, fixtures, viewport, folder);
        await writeFile(
          join(folder, "halls-" + viewport.width + ".json"),
          JSON.stringify(report, null, 2) + "\n",
        );
        console.info("会场对账和同名补签走查完成", viewport.width, report.images.length);
      }
    } finally {
      fixtures.close();
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run();
