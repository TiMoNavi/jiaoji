import { check, mockLogin, site } from "../../invitation-live-api.mjs";
import { button, click, createViewer, exclude, label, until, visit } from "../revision/sandbox.mjs";
import {
  observeApplications,
  profile,
  replayDraft,
  requests,
  unsent,
  verifyDelivery,
  verifyReason,
} from "../revision/application.mjs";
import { protectedViews } from "./contact-audit.mjs";
import { ready } from "../capture.mjs";
import { confirmTopics } from "../revision/draft-probe.mjs";
import { inspectDraft } from "../revision/pair-film.mjs";
import { openDiscovery } from "../revision/dual.mjs";
import { send } from "../revision/event.mjs";
import { bar, center, locked, observePanel, prompt, rawSource, section } from "./contact-proof.mjs";

const waiting = "已申请，等 TA 同意";
const compose = (page, peer) => prompt(page, "想认识" + peer.name);
const editor = (form) => form.getByRole("textbox", { name: "申请理由" });

async function home(actor, peer) {
  await actor.page.bringToFront();
  await rawSource(await visit(actor.page, peer.path), peer);
  await section(actor.page).locator(".qr-locked").first().waitFor();
  await center(actor.page);
}

// 只记录点击命中、弹层和授权复核的次数。页面内容和实际用户输入不进入诊断。
function noticeProbe(target) {
  const stats = { clicked: 0, opened: 0, removed: 0, checking: 0 };
  const detect = (event) => {
    if (event.target?.closest(target)) stats.clicked++;
  };
  const contains = (node, selector) => node.matches?.(selector) || node.querySelector?.(selector);
  const changes = new MutationObserver((entries) => {
    for (const entry of entries) {
      for (const node of entry.addedNodes) {
        if (contains(node, ".jj-contact-dialog")) stats.opened++;
        if (contains(node, ".jj-contact-bar [role=status]")) stats.checking++;
      }
      for (const node of entry.removedNodes)
        if (contains(node, ".jj-contact-dialog")) stats.removed++;
    }
  });
  changes.observe(document.body, { childList: true, subtree: true });
  document.addEventListener("click", detect, true);
  return () => {
    document.removeEventListener("click", detect, true);
    changes.disconnect();
    return {
      ...stats,
      hidden: document.hidden,
      locked: !!document.querySelector(target),
      alert: !!document.querySelector(".jj-contact-bar [role=alert]"),
      panel: !!document.querySelector(".jj-contact-dialog[open]"),
    };
  };
}

async function finishProbe(probe, complete, text) {
  const stats = await probe.evaluate((finish) => finish()).catch(() => null);
  await probe.dispose();
  if (!complete) console.error("锁定提示未完成", text ? "文字" : "示意图", stats ?? "页面已切换");
  else check(stats?.clicked === 1, "锁定提示应只点一次");
}

async function hint(page, title, choice = "知道了", text = false) {
  const target = text ? ".contact-links button[data-locked]" : ".qr-locked";
  const popup = prompt(page, title);
  const probe = await page.evaluateHandle(noticeProbe, target);
  let complete = false;
  try {
    await section(page).locator(target).first().click();
    await popup.waitFor();
    await click(popup, choice);
    await popup.waitFor({ state: "hidden" });
    complete = true;
  } finally {
    await finishProbe(probe, complete, text);
  }
}

export async function visitorViews(actor, peer, hold) {
  const { page } = actor;
  const guest = await createViewer(page.context().browser(), page.viewportSize().width);
  try {
    await guest.page.setViewportSize(page.viewportSize());
    let returned = false;
    const visitor = { page: guest.page, afterLogin: actor.id };
    await protectedViews([[visitor, peer, "访客回跳", () => returned]], async () => {
      await home(guest, peer);
      await locked(guest, peer, "guest");
      const login = bar(guest.page).getByRole("link", { name: "登录后申请认识" });
      await login.waitFor();
      await hold(guest.page, 0, "guest");
      await hint(guest.page, "登录后可以申请查看");
      await login.click();
      await guest.page.getByRole("link", { name: "以测试用户 alice 登录" }).waitFor();
      const target = new URL(guest.page.url());
      check(target.origin + target.pathname === mockLogin, "没有进入本机模拟登录");
      target.searchParams.set("login_hint", actor.hint);
      await observePanel({ ...guest, id: actor.id }, peer, undefined, "different", async () => {
        await guest.page.goto(target.href, { waitUntil: "domcontentloaded" });
        await guest.page.waitForURL(site + peer.path);
      });
      await label(bar(guest.page), "参加同一场活动后，可以申请").waitFor();
      check((await send(guest, "/api/account/me")).id === actor.id, "登录回跳后账号有误");
      returned = guest.page.url() === site + peer.path;
      check(returned, "核对账号时已经离开待申请主页");
    });
  } finally {
    await guest.context.close();
  }
  await protectedViews([[actor, peer, "不同场读者"]], async () => {
    await home(actor, peer);
    await locked(actor, peer, "different");
    await label(bar(page), "参加同一场活动后，可以申请").waitFor();
    check(!(await bar(page).getByRole("button").count()), "不同场时出现了申请按钮");
    await hold(page, 0, "different");
    await hint(page, "参加同一场活动后，可以申请", "知道了", true);
  });
}

async function manage(actor, peer, event, id, reason) {
  const { page } = actor;
  const dialog = prompt(page, "已申请，等" + peer.name + "同意");
  await click(bar(page), waiting);
  await label(dialog, reason).waitFor();
  await click(dialog, "补一句");
  const editor = prompt(page, "补一句给" + peer.name);
  const suffix = "想一起对照进楼时的定位记录。";
  await editor.getByRole("textbox", { name: "补充留言" }).fill(suffix);
  await click(editor, "发送补充");
  await editor.waitFor({ state: "hidden" });
  const expected = reason + "\n" + suffix;
  await button(bar(page), waiting).waitFor();
  await verifyReason(peer, actor, id, expected, true);
  await home(peer, actor);
  await button(bar(peer.page), "同意").waitFor();
  check(
    (await bar(peer.page).locator(".jj-received-note").textContent()).endsWith(expected),
    "申请补句没有送到对方主页",
  );
  await click(bar(peer.page), "跳过");
  await button(bar(peer.page), "想认识").waitFor();
  await page.bringToFront();
  await locked(actor, peer, "outgoing");
  await click(bar(page), waiting);
  await label(dialog, expected).waitFor();
  check(!(await button(dialog, "补一句").count()), "已经补充过不应允许再次补充");
  await click(dialog, "撤回申请");
  await button(bar(page), "想认识").waitFor();
  await until(
    () => requests(actor, event),
    (items) => !items.outgoing.length,
    "申请撤回后仍在待处理列表",
  );
}

export async function beforeNeed(actor, peer, event, hold) {
  return protectedViews(
    [
      [actor, peer, "手写申请"],
      [peer, actor, "查看补句"],
    ],
    () => handwritten(actor, peer, event, hold),
  );
}

async function handwritten(actor, peer, event, hold) {
  const { page } = actor;
  await home(actor, peer);
  const tracker = observeApplications(page);
  const replay = await replayDraft(actor, event, peer, undefined, true);
  try {
    await click(bar(page), "想认识");
    const form = compose(page, peer);
    await confirmTopics(form, replay, false);
    check(!(await editor(form).inputValue()), "没填需要就出现了申请理由");
    await hold(page, 0, "choose");
    const reason = "正在做导路手环，想请教进楼后定位偏移的问题。";
    await editor(form).fill(reason);
    await unsent(actor, peer, event, tracker);
    await click(form, "发送申请");
    await button(bar(page), waiting).waitFor();
    const id = await verifyDelivery(actor, peer, event, reason, tracker);
    await manage(actor, peer, event, id, reason);
    check(!replay.attempts.length, "本人手写申请或补充仍触发了起草");
  } finally {
    tracker.close();
    await replay.close();
  }
}

export async function openSender(actor, peer, event) {
  if (event) {
    await openDiscovery(actor, event);
    await observePanel(actor, peer, event, "available", () =>
      click(actor.page, "看" + peer.name + "的完整画像"),
    );
    await profile(actor.page, peer).waitFor();
  } else await observePanel(actor, peer, undefined, "available", () => home(actor, peer));
  await button(bar(actor.page), "想认识").waitFor();
  await center(actor.page);
  await locked(actor, peer, "available", event);
  for (const path of ["/api/profiles/" + peer.handle, "/api/profiles/" + peer.handle + "/page"])
    exclude(await send(actor, path), peer.contact, "/contacts/images/", "ticket=");
}

// 新关系确认后，先读一遍不依赖推荐号的本场资料，最后核对本人的账号。
// 注册监听后马上发送。提示必须在首次可点时打开，并且在来源换完后仍然可见。
function followChange(page, event, peer) {
  const afterSend = new WeakSet();
  const finalReview = new WeakSet();
  let sent = false;
  let detail = false;
  function begin(request) {
    if (sent) afterSend.add(request);
    if (detail) finalReview.add(request);
  }
  function receive(response) {
    const req = response.request();
    if (!response.ok()) return;
    if (req.method() === "POST" && response.url() === site + "/api/contacts/requests") sent = true;
    const url = new URL(req.url());
    if (
      afterSend.has(req) &&
      req.method() === "GET" &&
      url.origin === site &&
      url.pathname === "/api/match/people/" + peer.id &&
      url.searchParams.get("event_id") === event.id &&
      !url.searchParams.has("recommendation_id") &&
      !url.searchParams.has("grant_id")
    )
      detail = true;
  }
  page.on("request", begin);
  page.on("response", receive);
  return {
    fresh: (request) => afterSend.has(request),
    reviewed: (res) =>
      finalReview.has(res.request()) && res.ok() && res.url() === site + "/api/account/me",
    close() {
      page.off("request", begin);
      page.off("response", receive);
    },
  };
}

async function sendFromEvent(form, actor, peer, event) {
  const { page } = actor;
  const trace = followChange(page, event, peer);
  const title = "已申请，" + peer.name + "同意后可以查看";
  const target = ".contact-links button[data-locked]";
  const probe = await page.evaluateHandle(noticeProbe, target);
  const scope = profile(page, peer).filter({ has: button(bar(page), waiting) });
  const popup = prompt(page, title);
  let complete = false;
  try {
    const review = page.waitForResponse(trace.reviewed);
    const outgoing = observePanel(
      actor,
      peer,
      event,
      "outgoing",
      () => click(form, "发送申请"),
      trace.fresh,
    );
    const early = section(scope)
      .locator(target)
      .first()
      .click()
      .then(() => popup.waitFor());
    const [account] = await Promise.all([review, outgoing, early]);
    check((await account.json()).id === actor.id, "发件后复核账号已变化");
    await ready(page);
    check(await popup.isVisible(), "首次点击的申请提示在重读本场画像时消失");
    await click(popup, "知道了");
    await popup.waitFor({ state: "hidden" });
    complete = true;
  } finally {
    trace.close();
    await finishProbe(probe, complete, true);
  }
}

export async function apply(actor, peer, event, draft, hold, inEvent) {
  const { page } = actor;
  const tracker = observeApplications(page);
  const replay = await replayDraft(actor, event, peer, draft, !inEvent);
  try {
    await section(page).locator(".qr-locked").first().click();
    const ask = prompt(page, peer.name + "同意后可以查看");
    await ask.waitFor();
    await hold(page, 1600, "hint");
    await click(ask, "想认识");
    const form = compose(page, peer);
    await inspectDraft(page, form, draft, hold, replay);
    await unsent(actor, peer, event, tracker);
    if (inEvent) await sendFromEvent(form, actor, peer, event);
    else await click(form, "发送申请");
    await form.waitFor({ state: "hidden" });
    await button(bar(page), waiting).waitFor();
    const id = await verifyDelivery(actor, peer, event, draft.message, tracker, replay);
    await locked(actor, peer, "outgoing", inEvent ? event : undefined);
    await hold(page, 2100, "outgoing");
    if (!inEvent) await hint(page, "已申请，" + peer.name + "同意后可以查看", "知道了", true);
    return id;
  } finally {
    tracker.close();
    await replay.close();
  }
}

export async function openRecipient(actor, peer, event, reason) {
  const { page } = peer;
  await page.bringToFront();
  if (event) {
    await visit(page, "/inbox?event_id=" + event.id);
    const row = page.locator(".mail-card[data-pending]").filter({ hasText: actor.name });
    await observePanel(peer, actor, event, "incoming", () => click(row, "完整画像"));
    await profile(page, actor).waitFor();
  } else await observePanel(peer, actor, undefined, "incoming", () => home(peer, actor));
  await button(bar(page), "同意").waitFor();
  await center(page);
  await locked(peer, actor, "incoming", event);
  check(
    (await bar(page).locator(".jj-received-note").textContent()).endsWith(reason),
    "原申请理由没有在完整画像显示",
  );
  await hint(page, "你同意后，双方都能查看");
}
