import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  ApplicationSource,
  ApplicationDraftInput,
  ApplicationTopics,
  applicationDraftPath,
  applicationTopicsPath,
} from "@jiaoji/schema";

export const drafts = "/api" + applicationDraftPath;
export const topics = "/api" + applicationTopicsPath;

function quote(profile, role) {
  const fact = profile.facts.find((row) => row.role === role);
  assert(fact?.status === "confirmed" && fact.audience === "public");
  return fact.text;
}

// 只使用这两个走查里手填并获准引用的虚构原话。推荐专用的需要不能补进话题。
function choices(mine, peer, need) {
  const greeting = {
    id: "t_greeting",
    label: "只是想认识一下",
    mine: quote(mine, "identity"),
    theirs: quote(peer, "identity"),
  };
  if (!need) return { items: [greeting], automatic: null };
  assert(need.status === "active" && need.visibility === "members");
  const request = need.text.split("，")[0];
  const offer = quote(peer, "offer");
  assert(request.includes("看路径草图") && offer.includes("看路径草图"));
  const direct = {
    id: "t_route",
    label: "我" + request,
    mine: request,
    theirs: offer,
    need_by: "mine",
  };
  return { items: [direct, greeting], automatic: direct.id };
}

export function topicExample(source, mine, peer, need) {
  const selection = ApplicationTopics.parse({
    ...choices(mine, peer, need),
    revision: randomUUID(),
  });
  const attempts = [];
  let checked = false;
  return {
    selection,
    attempts,
    read(body) {
      assert.deepEqual(ApplicationSource.parse(body), source);
      checked = true;
      return selection;
    },
    fail(body) {
      assert(checked, "起草前必须先核对话题");
      const input = ApplicationDraftInput.parse(body);
      assert.deepEqual(input, {
        ...source,
        topic: selection.automatic ?? selection.items[0].id,
        revision: selection.revision,
        variant: input.variant,
      });
      assert(Number.isInteger(input.variant));
      attempts.push(input);
      return {
        error: { code: "unavailable", message: "暂时没写好。你可以自己写，照常发送申请。" },
      };
    },
  };
}

export async function checkTopics(form, state) {
  const options = form.locator(".jj-opening-topics");
  await options.waitFor();
  const sample = state.topic;
  const { items, automatic } = sample.selection;
  const buttons = options.getByRole("button");
  assert.deepEqual(
    await buttons.allTextContents(),
    items.map((item) => item.label),
  );
  for (const [i, item] of items.entries())
    assert.equal(await buttons.nth(i).getAttribute("aria-pressed"), String(item.id === automatic));
  if (!automatic) {
    await form.getByText("选一个，我来帮你写", { exact: true }).waitFor();
    assert.equal(sample.attempts.length, 0);
    assert.equal(await form.getByLabel("申请理由").inputValue(), "");
    assert(await form.getByRole("button", { name: "发送申请" }).isDisabled());
    await buttons.first().click();
  }
  await form.getByText("AI 暂时没写好，可以自己写，或换一种说法。").waitFor();
  assert.equal(sample.attempts.at(-1)?.variant, 0);
}
