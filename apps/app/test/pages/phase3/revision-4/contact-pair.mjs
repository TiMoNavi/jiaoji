/** 只取本轮已核准的第一对虚构人物。没有有效回包时不录模型画面。 */
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { join } from "../../../../../../scripts/e2e/registration-client.mjs";
import { first, publishPage } from "../../../../../../scripts/e2e/profile-needs-steps.mjs";
import { check, checkOrigins } from "../../invitation-live-api.mjs";
import { needAddress, room, send } from "../revision/event.mjs";
import { account, portrait, request } from "../revision/sandbox.mjs";

const sender = {
  name: "周禾",
  example: "he@demo.invalid",
  headline: "我在做导路手环，进楼后位置总是偏到隔壁",
  made: "我给导路手环打样过三版外壳",
  need: "想找人排查定位漂移",
};
const receiver = {
  name: "乔木",
  example: "mu@demo.invalid",
  headline: "我调试过室内定位，校准了转角的位置",
  offer: { category: "skill", text: "我能帮忙排查定位漂移" },
  need: "我想找人一起做手环外壳",
};

export function checkReplay(result) {
  const { message, mine, theirs, need } = result ?? {};
  check(
    mine === sender.headline && theirs === receiver.offer.text && need === sender.need,
    "回包依据与周禾和乔木的本场原话不符",
  );
  check(
    typeof message === "string" && message.length && Array.from(message).length <= 80,
    "申请理由为空或超过 80 字",
  );
  // 固定核准的这一条，避免把测试失败后的一次尝试或手写内容误录为模型输出。
  const digest = createHash("sha256")
    .update(JSON.stringify([mine, theirs, need, message]))
    .digest("hex");
  check(
    digest === "df2c9612ec4f699dcdfb3efedbc09703db27a6d886fa5cae289c187056bc801a",
    "申请理由与核准过的真实模型结果不一致",
  );
  return { message, mine, theirs, need };
}

export async function approvedDraft(path) {
  const raw = JSON.parse((await readFile(path, "utf8")).replace(/^\uFEFF/, ""));
  if (!Array.isArray(raw)) return checkReplay(raw);
  const row = raw.find((item) => item.n === 1);
  check(
    row &&
      row.sender === sender.name &&
      row.recipient === receiver.name &&
      row.seek === sender.need &&
      row.need === receiver.need &&
      row.chosen === "mine",
    "请选择本轮已核准的第一对虚构样例",
  );
  check(
    row.matched?.accepted && row.matched.aligned && row.matched.raw === row.result?.message,
    "起草记录没有通过模型结果核对",
  );
  return checkReplay(row.result);
}

function approvedFacts(profile, person) {
  const expected = new Set([person.headline, person.made ?? person.offer?.text]);
  const entries = profile.facts.filter((row) => row.status !== "confirmed");
  check(
    entries.some((row) => row.block === "cover" && row.text === person.headline),
    "发布前缺少本人可确认的一句话介绍",
  );
  check(
    entries.length === expected.size &&
      expected.size === 2 &&
      entries.every(
        (row) =>
          expected.delete(row.text) &&
          row.audience === "public" &&
          row.aiUse.includes("match_cite"),
      ),
    "示例资料不属于本次核准的两条公开原话，或未允许引用",
  );
  return entries.map(({ id }) => id);
}

async function publish(actor, person) {
  const { headline, made, offer } = person;
  const start = await send(actor, first);
  await send(actor, first, "PUT", 200, {
    draft_version: start.draft_version,
    material_ids: [],
    display_name: person.name,
    headline,
    ...(made ? { made } : {}),
    ...(offer ? { offer } : {}),
  });
  const { profile } = await send(actor, "/api/me/profile/draft");
  const facts = approvedFacts(profile, person);
  await send(actor, "/api/me/profile/facts/confirm", "POST", 200, { facts });
  const { result } = await publishPage(actor, await send(actor, first), true);
  const me = await send(actor, "/api/me");
  check(
    me.public_page &&
      me.handle &&
      me.share_path === "/p/" + me.handle &&
      result.public_profile?.owner?.handle === me.handle,
    "没有主动发布到同一人的个人主页",
  );
  return { handle: me.handle, path: me.share_path, version: result.pub_no };
}

async function replaceRegistration(actor, example) {
  const path = "/api/me/contacts";
  const saved = await send(actor, path);
  const initial = saved.items.find((row) => row.value === actor.contact);
  check(initial && saved.items.length === 1, "新账号已有未知联系方式");
  await send(actor, path + "/" + initial.id, "DELETE", 204);
  await send(actor, path, "POST", 201, {
    kind: "email",
    value: example,
    audience: "connected",
    label: "",
  });
  const { items } = await send(actor, path);
  check(
    items.length === 1 && items[0].value === example && items[0].audience === "connected",
    "示意邮箱没有按好友可见保存",
  );
  return { initial: actor.contact, contact: example };
}

async function preparePage(page, viewport) {
  page.setDefaultTimeout(30000);
  page.setDefaultNavigationTimeout(90000);
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: "reduce" });
}

// 上一段的在途核对全部完成后才换页。沿用两个独立登录上下文和本机网络限制，避免跨页轮询混进下一段。
export async function freshPages(...people) {
  for (const person of people) {
    const { page: previous, context } = person;
    const viewport = previous.viewportSize();
    check(!previous.isClosed() && previous.context() === context, "切换前账号窗口已变化");
    await previous.close();
    const page = await context.newPage();
    check(
      previous.isClosed() && page.context() === context && page.url() === "about:blank",
      "场景未从本账号独立空白页开始",
    );
    await preparePage(page, viewport);
    // sandbox 的 request 闭包指向注册页，需要与录像和交互使用的页面同时更新。
    person.page = page;
    person.request = (path, options) => request(page, path, options);
    const me = await send(person, "/api/account/me");
    check(me.id === person.id && me.display_name === person.name, "场景切换后登录身份有误");
  }
}

async function speaker(browser, viewport, person) {
  const actor = await account(browser, viewport.width, person.name);
  await preparePage(actor.page, viewport);
  // 周禾沿用未上传时的默认卡通，乔木沿用已上传的卡通，覆盖两条展示路径。
  if (person === receiver) await portrait(browser, actor);
  const email = await replaceRegistration(actor, person.example);
  const profile = await publish(actor, person);
  return { ...actor, ...email, ...profile, need: person.need };
}

export async function withContactPair(viewport, run) {
  checkOrigins();
  const browser = await chromium.launch({
    channel: "chrome",
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"],
  });
  try {
    const host = await account(browser, viewport.width, "手环工作坊主办");
    const actor = await speaker(browser, viewport, sender);
    const other = await speaker(browser, viewport, receiver);
    const errors = [];
    const watchPage = (page) => page.on("pageerror", () => errors.push(true));
    for (const person of [actor, other]) {
      watchPage(person.page);
      person.context.on("page", watchPage);
    }
    await run(host, actor, other);
    check(!errors.length, "双账号页面异常");
  } finally {
    await browser.close();
  }
}

export async function startRoom(host, actor, other) {
  const event = await room(host, "手环导览工作坊");
  await join(event, actor, "active");
  await join(event, other, "active");
  return event;
}

export async function fillNeeds(event, ...people) {
  for (const person of people) {
    const row = await send(person, needAddress(event), "POST", 200, {
      text: person.need,
      request_id: randomUUID(),
      visibility: "members",
    });
    check(
      row.text === person.need && row.visibility === "members" && row.status === "active",
      "本场需要没有按原话对同场成员开放",
    );
  }
}
