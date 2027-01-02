import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  admitted,
  button,
  click,
  dashboard,
  download,
  eventPath,
  exact,
  field,
  notice,
  shot,
} from "./ui.mjs";

const recap =
  "谢谢大家来江畔一起试走！从工坊到渡口，两处容易走错的岔路有了「转角路标」。慢行指南针用手机地图提前提示坡道，获得评委九分和两张观众票。欢迎在项目看板回看作品。下次试走时，我们会给桥下的岔路补拍一段短片。";

export async function sendRecap(c) {
  const page = await dashboard(c);
  const current = await c.read("host", eventPath(c));
  if (current.announcement === recap) {
    await exact(page.locator(".console-last"), recap).waitFor();
    return;
  }
  assert(!current.announcement, "已有其他公告，请先核对，本次不覆盖");
  // 普通点击会调用模型起草。直接打开页面提供的回顾链接，再手写正文。
  const link = await page.locator('a[href="#event-recap"]').getAttribute("href");
  assert.equal(link, "#event-recap");
  await c.go("host", c.state.hack.manage + link);
  const dialog = page.getByRole("dialog", { name: "发回顾" });
  await field(dialog, "回顾内容").fill(recap);
  assert(!(await dialog.getByRole("checkbox").isChecked()), "仅向场内成员发送，勿在邀请页公开");
  await dialog.getByText("预计通知 " + admitted.length + " 位已报名的人").waitFor();
  await shot(c, "host", "01-recap", "主办方写好回顾，确认只通知五名参加者", dialog);
  await click(dialog, "确认发送回顾");
  await dialog.getByRole("status").filter({ hasText: "正文仅本场成员可见。" }).waitFor();
  await shot(c, "host", "01-recap-sent", "回顾已保存，仅本场成员可见", exact(dialog, recap));
}

export async function readRecap(c) {
  const item = await notice(c, "announcement", "活动有新公告");
  await shot(c, "maker", "02-recap-notice", "林禾收到本场新公告", item);
  await item.click();
  const text = item.page().locator(".mh-copy").filter({ hasText: recap });
  await shot(c, "maker", "02-recap", "林禾打开回顾，看到比赛作品和评审结果", text);
}

async function records(path, columns) {
  const csv = await readFile(path, "utf8");
  // 这两份表只有固定列、时间和虚构姓名。逐行核对导出时的双引号与列数。
  const [header, ...body] = csv
    .replace(/^\uFEFF/, "")
    .trimEnd()
    .split(/\r?\n/);
  assert.equal(header, columns.map((name) => '"' + name + '"').join(","), "导出的表头有变化");
  const rows = new Map();
  for (const line of body) {
    const row = line.split(",").map((cell) => {
      assert(/^"[^"]*"$/.test(cell), "名单导出的单元格格式不符");
      return cell.slice(1, -1);
    });
    assert.equal(row.length, columns.length);
    assert(!rows.has(row[0]), "本场虚构参与者不应重名或重复导出");
    rows.set(row[0], row);
  }
  assert.equal(rows.size, admitted.length + 2, "应含五位参加者、一位候补和一份未通过的申请");
  return rows;
}

function compare(c, short, full) {
  for (const role of [...admitted, "wait", "denied"]) {
    const name = c.names[role];
    const active = admitted.includes(role);
    const outside = role === "wait" ? "候补" : "已退出";
    const row = full.get(name);
    assert(row, "详细报名表少了" + name);
    const [, state, duty, time, group, answer] = row;
    assert.equal(state, active ? "已入场" : outside);
    assert.equal(duty, role === "judge" ? "评委" : "");
    assert.equal(group, "");
    assert.equal(answer, active ? "已提交" : "");
    if (active) assert(time, "已入场但缺少入场时间");
    if (role === "wait") assert.equal(time, "");
    assert.deepEqual(short.get(name), [name, active ? "已报名" : outside, time], "两份名单不一致");
  }
}

export async function exportLists(c) {
  const members = await dashboard(c, "members");
  const panel = members.locator("#event-members");
  await click(panel, "已报名 " + admitted.length);
  const tools = panel.locator(".attendee-tools");
  const filename = await download(c, button(tools, "导出名单"), "01-roster.csv");
  const short = await records(filename, ["昵称", "状态", "入场时间"]);
  await shot(
    c,
    "host",
    "01-roster",
    "主办方导出名单，页面提示查看浏览器下载记录",
    tools.getByRole("status"),
  );
  const page = await dashboard(c, "report");
  const report = page.locator("#event-report");
  const path = await download(c, button(report, "导出报名表"), "01-registrations.csv");
  const full = await records(path, ["姓名", "状态", "身份", "入场时间", "班级", "报名答卷"]);
  compare(c, short, full);
  await shot(
    c,
    "host",
    "01-export",
    "主办方下载包含身份和答卷状态的详细报名表",
    report.getByText(/已请求下载报名表/),
  );
}
