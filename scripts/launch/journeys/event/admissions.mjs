import assert from "node:assert/strict";
import {
  admitted,
  button,
  click,
  dashboard,
  eventPath,
  exact,
  field,
  part,
  shot,
  title,
  until,
} from "./ui.mjs";

export const answers = {
  maker: "我走访了江边的楼梯和坡道，想用 Figma 画一套转角提示，和前端搭档一起做进手机地图。",
  partner: "我会用 TypeScript 和定位做步行导航，想找懂无障碍设计的伙伴，把绕行变得容易一些。",
  judge: "我在社区做出行调研，想试用大家的作品，看看第一次来的人能不能跟着走。",
  later: "我在收集沿岸的口述史，想和大家一起录下渡口和桥下的声音，试做一套声音路标。",
  visitor: "我拍过几场社区活动，想拍一段步行路线的短片，把路上的岔口剪清楚。",
  denied: "想给沿江小店拍一组探店照片，看看能不能找到一起摆摊的朋友。",
  wait: "我常带小朋友去江边观鸟，想用地图标记适合推车和停留的地方。",
};

export async function scanInvite(c) {
  const link = await c.scan(c.file("01-invitation.png"));
  assert.equal(link, new URL(c.state.hack.home, c.origin).href, "海报码不属于本场活动");
  const page = await c.go("maker", link);
  const apply = page.locator("button.ev-primary:enabled").filter({ hasText: /^申请参加$/ });
  await apply.waitFor();
  assert.equal(await page.locator(".sky-welcome[open]").count(), 0, "扫码时被首页介绍挡住了");
  await page.getByRole("heading", { name: title, exact: true }).waitFor();
  await shot(c, "maker", "02-invitation", "首次扫码直接看到江畔造物黑客松，可以申请参加");
  await apply.click();
  await c.register("maker");
  await page.getByRole("dialog", { name: "报名参加" }).waitFor();
}

async function answer(c, role, dialog) {
  const start = button(dialog, "开始");
  const question = field(dialog, "为什么想来");
  const submit = button(dialog, "申请参加");
  await start.or(question).or(submit).waitFor();
  if (await start.isVisible()) await start.click();
  await question.or(submit).waitFor();
  if (await question.isVisible()) {
    await question.fill(answers[role]);
    if (role === "maker")
      await shot(c, role, "02-answer", "林禾回答为什么想来，想找人一起做无障碍地图", question);
    await click(dialog, "下一步");
    await exact(dialog, "看一眼，没问题就提交").waitFor();
  }
  await dialog.getByText(answers[role]).waitFor();
  if (role === "maker") await shot(c, role, "02-confirm", "提交前确认报名回答和审核规则", submit);
  await submit.click();
}

export async function request(c, role, page) {
  if (!page) {
    page = await c.login(role, c.state.hack.home);
    await button(page, "申请参加").or(button(page, "待审核 · 查看申请")).click();
  }
  const dialog = page.locator("dialog.en-admission[open]");
  const pending = dialog.locator(".en-pending");
  await pending.or(dialog.locator(".en-answer")).waitFor();
  if (!(await pending.isVisible())) await answer(c, role, dialog);
  await pending.getByText(/申请正等待主办方审核/).waitFor();
  await pending.locator(".en-sheet").getByText(answers[role]).waitFor();
  const id = role === "maker" ? "02-pending" : "01-request-" + role;
  await shot(
    c,
    role,
    id,
    c.names[role] + "已提交报名申请，等待主办方审核",
    button(pending, "刷新进度"),
  );
}

async function members(c) {
  const page = await dashboard(c, "members");
  const list = page.locator("#event-members");
  await list.locator(".attendee-tools").waitFor();
  return list;
}

function findRow(list, state, name) {
  return list.locator('tr[data-state="' + state + '"]').filter({ has: exact(list.page(), name) });
}

async function member(c, role) {
  const { items } = await c.read("host", eventPath(c) + "/members");
  return items.find((row) => row.display_name === c.names[role]);
}

async function decide(c, role, list) {
  await list.getByRole("button", { name: /^待审核/ }).click();
  const name = c.names[role];
  const row = findRow(list, "pending", name);
  const reply = row.locator(".attendee-excerpt p").filter({ hasText: answers[role] });
  await reply.waitFor();
  if (role === "maker") await shot(c, "host", "01-review", "主办方看到林禾填写的报名回答", row);
  const action = role === "denied" ? "不通过" : "通过";
  if (role === "denied") {
    c.state.organizing.declineRequested = true;
    await c.save();
  }
  await click(row, action);
  const receipt = list.locator(".attendee-receipt").filter({ hasText: name + " · " + action });
  await receipt.waitFor();
  if (role === "denied") {
    await shot(c, "host", "01-decline", "主办方选择不通过韩青的申请，在倒计时内可撤销", receipt);
  }
  await receipt.waitFor({ state: "hidden", timeout: 30_000 });
}

async function review(c, role) {
  const list = await members(c);
  const current = await member(c, role);
  const expected = role === "denied" ? undefined : role === "wait" ? "waitlisted" : "active";
  if (current?.state === expected) {
    if (role === "denied")
      assert(c.state.organizing.declineRequested, "韩青没有出现在待审核名单中，还不能判定已经拒绝");
    return;
  }
  assert.equal(current?.state, "pending", "未找到" + c.names[role] + "的待审核申请");
  if (!current.pending_decision) await decide(c, role, list);
  else
    assert.equal(
      current.pending_decision.action,
      role === "denied" ? "reject" : "approve",
      "名单中有不同的待处理操作",
    );
  // 每次都等到撤销期结束且名额实际归属确定，才审下一份申请。
  await until(
    () => member(c, role),
    (item) => item?.state === expected,
    c.names[role] + "的审核结果和预期不同",
  );
  if (role === "denied" && !current.pending_decision) {
    await shot(
      c,
      "host",
      "01-declined",
      "韩青的申请已处理，结果为不通过",
      exact(list, "已处理，不通过。"),
    );
  }
}

async function roster(c) {
  const list = await members(c);
  await button(list, "待审核 0").waitFor();
  await click(list, "已报名 " + admitted.length);
  for (const role of admitted) await findRow(list, "active", c.names[role]).waitFor();
  await shot(
    c,
    "host",
    "01-admitted",
    "主办方看到五人已报名，名额用完",
    findRow(list, "active", c.names.maker),
  );
  await click(list, "候补 1");
  await shot(
    c,
    "host",
    "01-waitlist",
    "批准最后一份申请后，陆遥排入候补",
    findRow(list, "waitlisted", c.names.wait),
  );
}

export async function admissions(c) {
  const order = ["denied", ...admitted, "wait"];
  for (const role of order) {
    if (role !== "maker") await part(c, "apply-" + role, () => request(c, role));
  }
  for (const role of order) await part(c, "admit-" + role, () => review(c, role));
  await part(c, "roster", roster);
}
