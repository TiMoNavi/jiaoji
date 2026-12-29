/** 话题由本机网关核对。只拦截模型调用，不伪造话题、申请、收件或好友授权。 */
import { check, site } from "../../invitation-live-api.mjs";
import { button, label } from "./sandbox.mjs";

const draft = site + "/api/conversations/drafts/application";
const referenceFields = ["event_id", "target_id", "recommendation_id", "origin"];

function source(input, expected) {
  if (!input || input.event_id !== expected.event || input.target_id !== expected.peer)
    return false;
  if (expected.profile) return input.origin === "profile" && !input.recommendation_id;
  return !input.origin && /^[0-9a-f-]{36}$/i.test(input.recommendation_id);
}

async function readTopics(response, expected) {
  const request = response.request();
  const input = request.method() === "POST" && request.postDataJSON();
  if (!response.ok() || !source(input, expected)) return;
  if (Object.keys(input).some((key) => !referenceFields.includes(key))) return;
  const { items, automatic, revision } = await response.json();
  if (!items?.length || items.length > 3 || !revision) return;
  if (
    !items.every((item) => /^t_.+/.test(item.id)) ||
    new Set(items.map(({ id }) => id)).size !== items.length
  )
    return;
  if (automatic && !items.some((item) => item.id === automatic && item.need_by === "mine")) return;
  return { items, automatic, revision, recommendation: input.recommendation_id };
}

function canWrite(input, topics, approved) {
  const fields = [...referenceFields, "variant", "topic", "revision"];
  if (
    !topics ||
    input.revision !== topics.revision ||
    input.recommendation_id !== topics.recommendation
  )
    return false;
  if (Object.keys(input).some((key) => !fields.includes(key))) return false;
  const item = topics.items.find((row) => row.id === input.topic);
  if (!item) return false;
  if (!approved) return true;
  return (
    input.topic === topics.automatic &&
    item.mine === approved.need &&
    item.theirs === approved.theirs
  );
}

export async function replayDraft({ page }, event, peer, approved, profile = false) {
  const expected = { event: event.id, peer: peer.id, profile };
  const attempts = [];
  let topics;
  let invalid = false;
  const observe = (response) => {
    if (response.url() === draft + "/topics")
      topics = readTopics(response, expected).catch(() => undefined);
  };
  const onDraft = async (route) => {
    const request = route.request();
    const input = request.method() === "POST" && request.postDataJSON();
    attempts.push(input);
    if (!source(input, expected) || !canWrite(input, await topics, approved)) {
      invalid = true;
      return route.abort();
    }
    return approved
      ? route.fulfill({ json: approved })
      : route.fulfill({
          status: 503,
          json: { error: { code: "unavailable", message: "请手写申请。" } },
        });
  };
  page.on("response", observe);
  await page.route(draft, onDraft);
  return {
    attempts,
    read: () => topics,
    matches: (key) => !invalid && attempts.some((entry) => entry.recommendation_id === key),
    close: () => {
      page.off("response", observe);
      return page.unroute(draft, onDraft);
    },
  };
}

export async function confirmTopics(form, replay, automatic, approved) {
  const failure = "AI 暂时没写好，可以自己写，或换一种说法。";
  const status = automatic ? (approved ? "写好了，你可以直接改" : failure) : "选一个，我来帮你写";
  await label(form, status).waitFor();
  const topics = await replay.read();
  check(topics && Boolean(topics.automatic) === automatic, "未按本场可见需要选择起草时机");
  const choices = form.locator(".jj-opening-topics");
  check((await choices.getByRole("button").count()) === topics.items.length, "页面与可用话题不符");
  for (const item of topics.items) {
    const selected = await button(choices, item.label).getAttribute("aria-pressed");
    check(selected === String(item.id === topics.automatic), "话题选中状态不正确");
  }
  if (!automatic) {
    check(!replay.attempts.length, "尚未选择话题就调用了起草");
    return topics;
  }
  check(
    replay.attempts.length === 1 &&
      replay.matches(topics.recommendation) &&
      replay.attempts[0].topic === topics.automatic,
    "自动起草未使用同一话题或被重复请求",
  );
  return topics;
}

export async function chooseGreeting(form, replay) {
  const offered = await confirmTopics(form, replay, false);
  const greeting = offered.items.find((item) => !item.need_by);
  check(greeting, "缺少仅打招呼的话题");
  await button(form, greeting.label).click();
  await label(form, "AI 暂时没写好，可以自己写，或换一种说法。").waitFor();
  check(
    replay.attempts.length === 1 &&
      replay.matches(offered.recommendation) &&
      replay.attempts[0].topic === greeting.id,
    "本人选择之后起草话题有误",
  );
}
