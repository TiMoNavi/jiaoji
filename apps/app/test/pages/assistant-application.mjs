// 只给离线助手走查提供一位虚构成员。话题与草稿是接口样例，不用于评判模型。
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { origin } from "./backend.mjs";
import { date } from "./fixtures.mjs";

const draft = "/conversations/drafts/application";
const topics = draft + "/topics";
const requests = "/contacts/requests";
const inbox = "/contacts/inbox";
const button = (root, name) => root.getByRole("button", { name, exact: true });
const channel = (id) => "/profiles/by-id/" + id + "/contacts";
const topic = { id: "t_1", label: "只是想认识一下", mine: "画地图", theirs: "测试过纸桥承重" };

export function prepareCandidate(data, candidate) {
  const profile = structuredClone(data["/profiles/shiori/page"].profile);
  profile.owner = { displayName: candidate.name, handle: "bridge-maker" };
  profile.facts[0].aiUse = ["build", "match_rank", "match_cite"];
  profile.facts[0].text = topic.theirs;
  profile.facts[0].data.headline = topic.theirs;
  const key = "/match/people/" + candidate.id;
  const event = data["/events"].joined[0].id;
  data[key] = { brief: candidate, page: profile, facts: [] };
  data[inbox] = { incoming: [], outgoing: [], contacts: [], pending_limit: 20 };
  const contacts = channel(candidate.id);
  data[contacts] = {
    state: "available",
    pub_no: profile.meta.publishedNo,
    peer_id: candidate.id,
    viewer_id: data["/account/me"].id,
    event_id: event,
    items: [],
  };
  data[topics] = { items: [topic], automatic: null, revision: "bridge-first" };
  data[draft] = {
    message: "我在画地图，你测试过纸桥承重，想请教你怎样测试承重？",
    mine: topic.mine,
    theirs: topic.theirs,
  };
  return { key, event, contacts };
}

async function receive({ page, data }, source, message) {
  await page.route(origin + "/api" + requests, (route) => {
    const request = route.request();
    assert.equal(request.method(), "POST");
    const body = request.postDataJSON();
    assert(body.request_id);
    assert.deepEqual(body, { ...source, message, request_id: body.request_id });
    const panel = data[channel(source.target_id)];
    assert.equal(panel.state, "available");
    const id = randomUUID();
    data[requests] = { id, status: "pending", already_sent: false };
    Object.assign(panel, { state: "outgoing", grant_id: id, supplemented: false });
    data[inbox].outgoing.push({
      id,
      event_id: source.event_id,
      targetId: source.target_id,
      status: "pending",
      supplemented: false,
      message: body.message,
      createdAt: date,
      avatar_url: null,
    });
    return route.fallback();
  });
}

export async function introduce(test, candidate, card) {
  const { page, data, calls } = test;
  const source = {
    target_id: candidate.id,
    event_id: data["/events"].joined[0].id,
    recommendation_id: candidate.recommendation_id,
  };
  const posted = (path) =>
    calls.filter(({ key }) => key === path).map(({ body }) => JSON.parse(body));
  const message = "想聊聊怎样测试承重。";
  await receive(test, source, message);
  await card.getByRole("button").click();
  const drawer = page.getByRole("dialog", { name: candidate.name + "的完整画像" });
  await button(drawer, "想认识").click();
  const sheet = page.getByRole("dialog", { name: "想认识" + candidate.name });
  await sheet.getByText("选一个，我来帮你写").waitFor();
  assert.deepEqual(posted(topics), [source]);
  assert.deepEqual(posted(draft), []);
  await button(sheet, topic.label).click();
  await sheet.getByText("写好了，你可以直接改").waitFor();
  const field = sheet.getByLabel("申请理由");
  assert.equal(await field.inputValue(), data[draft].message);
  const choice = { variant: 0, topic: topic.id, revision: data[topics].revision };
  assert.deepEqual(posted(draft), [{ ...source, ...choice }]);
  await field.fill(message);
  assert.equal(posted(requests).length, 0);
  await button(sheet, "发送申请").click();
  await button(drawer, "已申请，等 TA 同意").click();
  const receipt = page.getByRole("dialog", { name: "已申请，等" + candidate.name + "同意" });
  await receipt.getByText(message, { exact: true }).waitFor();
  assert.equal(posted(requests).length, 1);
  await button(receipt, "知道了").click();
  await button(drawer, "关闭").click();
}
