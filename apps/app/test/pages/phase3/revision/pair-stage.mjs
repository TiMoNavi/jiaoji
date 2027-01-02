/** 两个刚注册的虚构账号，仅使用 scripts/e2e 创建的临时服务和本机模拟登录。 */
import { chromium } from "playwright";
import { first, publishPage } from "../../../../../../scripts/e2e/profile-needs-steps.mjs";
import { join } from "../../../../../../scripts/e2e/registration-client.mjs";
import { proof, send } from "./event.mjs";
import { account, portrait } from "./sandbox.mjs";
import { check, checkOrigins } from "../../invitation-live-api.mjs";

export const seekerFacts = {
  headline: "走一遍新生报到路线，画一张不迷路的地图",
  made: "为校园开放日画了三条无障碍导览路线",
  part: "我负责走查、制图和新生试走",
  offer: { category: "skill", text: proof.mine },
  interest: "喜欢收集手绘地图",
};

async function seekerProfile(seeker) {
  const draft = await send(seeker, first);
  await send(seeker, first, "PUT", 200, {
    draft_version: draft.draft_version,
    material_ids: [],
    ...seekerFacts,
  });
  const { profile } = await send(seeker, "/api/me/profile/draft");
  const facts = profile.facts.filter((row) => row.status !== "confirmed").map((row) => row.id);
  check(facts.length >= 4, "主角的画像未保留");
  await send(seeker, "/api/me/profile/facts/confirm", "POST", 200, { facts });
  await publishPage(seeker, await send(seeker, first), false);
}

// 需要核对发送后能否继续看下一位时，再加入一名虚构成员。
export async function anotherCandidate(room, host) {
  const browser = host.page.context().browser();
  const person = await account(browser, 390, "许遥");
  await join(room, person, "active");
  const draft = await send(person, first);
  const body = {
    draft_version: draft.draft_version,
    material_ids: [],
    headline: "我把定位记录画成看得懂的热力图",
    made: "为展厅做过室内定位漂移的对比图",
    part: "手绘展厅平面图，再标出信号最不稳定的地方",
    offer: { category: "skill", text: "校准室内定位，把误差记录画成路线图" },
    interest: "旧城散步和丝网印刷",
  };
  const result = await person.request(first, { method: "PUT", body });
  check(result.status === 200, "保存示例内容应返回 200，收到 " + result.status);
  const { profile } = await send(person, "/api/me/profile/draft");
  const facts = profile.facts.filter((row) => row.status !== "confirmed").map((row) => row.id);
  await send(person, "/api/me/profile/facts/confirm", "POST", 200, { facts });
  await publishPage(person, await send(person, first), false);
  await person.context.close();
  return person;
}

export async function withPair(width, action) {
  checkOrigins();
  const browser = await chromium.launch({
    channel: "chrome",
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"],
  });
  try {
    const host = await account(browser, width, "巷口主办");
    const actor = await account(browser, width, "林禾");
    const other = await account(browser, width, "乔岚");
    await portrait(browser, other);
    await seekerProfile(actor);
    const errors = [];
    for (const { page } of [actor, other]) page.on("pageerror", () => errors.push("页面异常"));
    await action(host, actor, other);
    check(!errors.length, "双账号页面异常");
  } finally {
    await browser.close();
  }
}
