import assert from "node:assert/strict";
import { button, click, exact, field, shot, teamName, visit } from "./ui.mjs";

const messages = {
  partner: "我可以用 TypeScript 接入定位，把你画的坡道提示放在转角前。",
  visitor: "我刚看了转角路标，能和你们一起拍一段从台阶绕到坡道的短片吗？",
};

export function titledCard(area, name) {
  const heading = area.page().getByRole("heading", { name, exact: true });
  return area.locator("article.ac-card").filter({ has: heading });
}

async function start(c, area) {
  await click(area, "建一支队伍");
  const form = area.locator("form.ac-form");
  await field(form, "队名").fill(teamName);
  await field(form, "招募说明").fill(
    "让推车经过江边的人提前看到坡道入口，少走回头路。欢迎熟悉地图或会拍路线短片的伙伴。",
  );
  await field(form, "想做什么").fill("走到转角前，手机上就能看到哪里有台阶，哪里能平缓绕行。");
  await field(form, "做到哪了").fill("试走了江畔工坊到渡口这一段，画好了两处岔路的原型。");
  await form.getByLabel(/缺口/).fill("地图前端、路线摄影");
  await shot(
    c,
    "maker",
    "06-recruit",
    "林禾写下队伍方向、已完成的试走和还缺的伙伴",
    form.getByRole("textbox", { name: "想做什么", exact: true }),
  );
  await click(form, "确认建队");
}

export async function createTeam(c) {
  const area = await visit(c, "maker", "team");
  const team = titledCard(area, teamName);
  await team.or(button(area, "建一支队伍")).waitFor();
  if (!(await team.isVisible())) await start(c, area);
  await exact(team, "我的队伍").waitFor();
  await team
    .locator(".ac-members")
    .filter({ hasText: c.names.maker + "（队长）" })
    .waitFor();
  await shot(c, "maker", "06-team", "慢行指南针开始招募，林禾是队长", team.locator("h3"));
}

export async function applyToTeam(c, role, area) {
  const team = titledCard(area ?? (await visit(c, role, "team")), teamName);
  await exact(team.locator(".ac-gaps"), role === "visitor" ? "路线摄影" : "地图前端").waitFor();
  const pending = team.getByText("已申请 · 待队长处理");
  const apply = button(team, "申请加入");
  await apply.or(pending).waitFor();
  if (!(await pending.isVisible())) {
    await apply.click();
    const text = team.getByRole("textbox", {
      name: "给" + teamName + "的留言（选填）",
      exact: true,
    });
    await text.fill(messages[role]);
    await shot(
      c,
      role,
      "06-note-" + role,
      c.names[role] + "填写入队留言，说明自己可以帮什么忙",
      text,
    );
    await click(team, "发送申请");
  }
  await shot(c, role, "06-applied-" + role, c.names[role] + "的入队申请等待队长处理", pending);
}

export async function processRequest(c, role) {
  const team = titledCard(await visit(c, "maker", "team"), teamName);
  const request = team.locator(".ac-applicants").filter({ hasText: messages[role] });
  const joined = team.locator(".ac-members").filter({ hasText: c.names[role] });
  await request.or(joined).waitFor();
  if (await request.isVisible()) {
    await exact(request, c.names[role]).waitFor();
    await shot(
      c,
      "maker",
      "06-received-" + role,
      "队长林禾看到" + c.names[role] + "的入队申请和留言",
      request,
    );
    if (role === "visitor") return;
    await click(request, "同意入队");
  }
  assert.equal(role, "partner", "扫码来访的周望应在等待答复");
  await shot(c, "maker", "02-crew", "林禾同意陈屿入队，成员列表显示两人", joined);
}

export async function checkMembership(c) {
  const team = titledCard(await visit(c, "partner", "team"), teamName);
  await exact(team, "我的队伍").waitFor();
  const members = team.locator(".ac-members");
  await members.filter({ hasText: c.names.maker + "（队长）" }).waitFor();
  assert((await members.innerText()).includes(c.names.partner));
  await shot(c, "partner", "06-joined", "陈屿加入慢行指南针，看到队长和自己的名字", members);
}
