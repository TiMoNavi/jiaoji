import { check, site } from "../../invitation-live-api.mjs";
import { button, click, exclude, fits, label, until, visit } from "./sandbox.mjs";
import { send } from "./event.mjs";

const create = "/api/contacts/requests";
const draft = "/api/conversations/drafts/application";
export const requests = (person, event) => send(person, create + "?event_id=" + event.id);
const inbox = (person, peer) => send(person, "/api/contacts/inbox?peer_id=" + peer.id);
export const composer = (page) => page.getByRole("dialog", { name: "好友申请" });
export const profile = (page, other) =>
  page.getByRole("dialog", { name: other.name + "的完整画像", exact: true });
export const agreement = "同意后，双方能看到彼此愿意给好友看的联系方式。";

// 只替换独立起草的回包。验证操作和申请的推荐号相同，其他接口始终走临时服务。
export async function replayDraft({ page }, event, peer, approved) {
  const refs = new Set();
  let invalid = false;
  const onDraft = async (route) => {
    const request = route.request();
    const input = request.method() === "POST" && request.postDataJSON();
    if (
      !input ||
      input.event_id !== event.id ||
      input.target_id !== peer.id ||
      !/^[0-9a-f-]{36}$/i.test(input.recommendation_id) ||
      Object.keys(input).some(
        (key) => !["event_id", "target_id", "recommendation_id", "variant"].includes(key),
      )
    ) {
      invalid = true;
      return route.abort();
    }
    refs.add(input.recommendation_id);
    return approved
      ? route.fulfill({ json: approved })
      : route.fulfill({
          status: 503,
          json: { error: { code: "unavailable", message: "请手写申请。" } },
        });
  };
  await page.route(site + draft, onDraft);
  return {
    matches: (key) => !invalid && refs.has(key),
    close: () => page.unroute(site + draft, onDraft),
  };
}

export function observeApplications(page) {
  const attempts = [];
  const collect = (request) => {
    if (request.method() === "POST" && request.url() === site + create)
      attempts.push(request.postDataJSON());
  };
  page.on("request", collect);
  return { attempts, close: () => page.off("request", collect) };
}

export async function unsent(actor, peer, event, tracker) {
  check(!(await requests(peer, event)).incoming.length, "未点发送就收到了申请");
  check(!(await requests(actor, event)).outgoing.length, "未点发送就产生了申请");
  check(!tracker.attempts.length, "未点发送就调用了申请接口");
}

export async function sendChecked(actor, peer, event, reason, tracker, replay) {
  await unsent(actor, peer, event, tracker);
  const form = composer(actor.page);
  await click(form, "发送申请");
  await form.waitFor({ state: "hidden" });
  await label(actor.page, "已向" + peer.name + "发送申请。").waitFor();
  const { attempts } = tracker;
  check(attempts.length === 1, "一次点击必须只发出一份申请");
  const [sent] = attempts;
  check(
    sent.target_id === peer.id && sent.event_id === event.id && sent.message === reason,
    "申请内容或场次不一致",
  );
  check(replay.matches(sent.recommendation_id), "起草与发送应对应同一条推荐");
  const result = await until(
    () => requests(peer, event),
    (r) => r.incoming.length === 1,
    "申请未送达",
  );
  exclude(result, actor.contact, peer.contact);
  const incoming = result.incoming[0];
  check(incoming.requesterId === actor.id && incoming.event_id === event.id, "送达了错误的申请人");
  await verifyReason(peer, actor, incoming.id, reason, false);
  return incoming.id;
}

export async function verifyReason(receiver, sender, id, reason, supplemented) {
  const entry = await inbox(receiver, sender);
  exclude(entry, receiver.contact, sender.contact);
  const item = entry.incoming.find((row) => row.id === id);
  check(
    item?.status === "pending" && item.message === reason && item.supplemented === supplemented,
    "来件应完整保留原申请和补充",
  );
}

export async function checkIncoming(page, sender, reason) {
  await label(page, "TA 想认识你").first().waitFor();
  await label(page.locator(".jd-arrival-note"), reason).waitFor();
  await label(page.locator(".jd-arrival-actions"), agreement).waitFor();
  check(
    (await page.locator(".jd-arrival").innerText()).includes(sender.name),
    "来件与发件人不一致",
  );
  await fits(page);
}

export async function acceptOnce(sender, receiver, event, id, scope) {
  const { page } = receiver;
  exclude(await inbox(sender, receiver), receiver.contact);
  exclude(await inbox(receiver, sender), sender.contact);
  exclude(await page.locator("body").innerText(), sender.contact, receiver.contact);
  await label(scope, agreement).waitFor();
  const calls = [];
  const observe = (req) => {
    if (req.method() === "PATCH" && req.url() === site + create + "/" + id)
      calls.push(req.postDataJSON());
  };
  page.on("request", observe);
  try {
    await click(scope, "同意");
    await until(
      () => requests(receiver, event),
      (r) => !r.incoming.length,
      "点一次同意后仍未完成",
    );
    check(calls.length === 1 && calls[0].decision === "accepted", "只允许提交一次同意");
    check(!(await requests(sender, event)).outgoing.length, "同意后仍有待处理申请");
  } finally {
    page.off("request", observe);
  }
}

export async function verifyFriend(person, other, grantId) {
  const data = await inbox(person, other);
  const current = data.contacts.find((row) => row.user_id === other.id && row.grant_id === grantId);
  check(
    current?.channels.some((c) => c.value === other.contact),
    "好友缺少获准的联系方式",
  );
}

export async function readOnClick(page, scope, name, peer) {
  const url = site + "/api/contacts/inbox" + (peer ? "?peer_id=" + peer.id : "");
  await Promise.all([
    page.waitForResponse(
      (res) => res.url() === url && res.request().method() === "GET" && res.ok(),
    ),
    click(scope, name),
  ]);
}

// 只把最终交给剪贴板的文本存到本页面内存，不覆盖操作者的系统剪贴板。
async function copyInPage(page, footer, expected) {
  await page.evaluate(() => {
    let text = "";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        async write([item]) {
          text = await (await item.getType("text/plain")).text();
        },
        async writeText(value) {
          text = value;
        },
        async readText() {
          return text;
        },
      },
    });
  });
  try {
    await click(footer, "复制");
    await button(footer, "已复制").waitFor();
    const copied = await page.evaluate(
      async (value) => (await navigator.clipboard.readText()) === value,
      expected,
    );
    check(copied, "复制内容与对方授权渠道不符");
  } finally {
    await page.evaluate(() => {
      delete navigator.clipboard;
    });
  }
}

export async function assertFriend(person, other, event, id) {
  const { page } = person;
  await verifyFriend(person, other, id);
  await page.bringToFront();
  await visit(page, "/inbox?event_id=" + event.id);
  await page.locator('.mail-list[aria-busy="false"]').waitFor();
  await readOnClick(page, page.locator(".mail-tabs"), "好友");
  const row = page.locator(".mail-card[data-contact]").filter({ hasText: other.name });
  const shared = row.locator(".jj-friend-channels");
  await shared.waitFor();
  check((await shared.innerText()).includes(other.contact), "好友栏未重读对方授权");
  await click(row, "完整画像");
  const detail = profile(page, other);
  const channel = detail.locator(".paper-scroll #contact .contact-links");
  const footer = detail.locator(".paper-actions .jj-friend-channels");
  await channel.scrollIntoViewIfNeeded();
  await channel.waitFor();
  await footer.waitFor();
  check((await channel.innerText()).includes(other.contact), "完整画像的联系我缺少好友渠道");
  check((await footer.innerText()).includes(other.contact), "完整画像的底栏缺少好友渠道");
  const visible = await footer.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return box.bottom <= innerHeight + 1 && box.top >= 0;
  });
  check(visible, "好友渠道未在完整画像的底栏中显示");
  await fits(page);
  await copyInPage(page, footer, other.contact);
  await click(detail, "关闭");
}
