import assert from "node:assert/strict";

export const stageOf = (page, step) => page.locator('[data-interview-step="' + step + '"]');
const button = (root, name) => root.getByRole("button", { name, exact: true });

export async function answer(page, step, text, take) {
  const area = stageOf(page, step);
  const input = area.getByRole("textbox");
  await input.fill(text);
  await input.blur();
  if (take) await take("fill", input);
  await button(area, "下一步").click();
}

export async function manualStart(page) {
  await button(stageOf(page, "welcome"), "接着聊").click();
  await button(stageOf(page, "sources"), "没有，直接聊").click();
}

// 通用画像从空草稿起步。每题分别提交，核对和发布仍须脚本明确点击。
export async function handFill(page, { headline, offer, interest }, take) {
  if (interest) {
    await button(stageOf(page, "welcome"), "只写一项兴趣").click();
    await answer(page, "interest", interest, take);
  } else {
    await manualStart(page);
    await button(stageOf(page, "made"), "跳过这题").click();
    await button(stageOf(page, "part"), "跳过这题").click();
    await answer(page, "offer", offer);
  }
  await button(stageOf(page, "photos"), "先用默认头像").click();
  const review = stageOf(page, "review");
  if (headline) {
    await button(review, "补一句介绍").click();
    await answer(page, "headline", headline, take);
  }
  await review.getByRole("heading", { name: "先核对一遍内容" }).waitFor();
  assert.equal(await page.locator(".iv-thread").count(), 0);
}

export async function previewPanel(page) {
  await button(stageOf(page, "review"), "都对，看看效果").click();
  const panel = page.getByRole("region", { name: "预览与发布" });
  await panel.getByRole("heading", { name: "别人会看到什么" }).waitFor();
  return panel;
}

// 旧页面走查只使用 fixtures.mjs 里已公开的虚构封面。多种可见范围由 checklist-api 验证。
export async function preparePreview(page, data) {
  data["/me/contact-qrs"] ??= { wechat: false, social: false };
  for (const event of data["/events"].joined) {
    data["/match/events/" + event.id + "/needs"] ??= {
      default_visibility: "members",
      writable: true,
      items: [],
    };
  }
  await page.route(/\/api\/me\/profile\/preview(\?|$)/, async (route) => {
    const request = route.request();
    assert.equal(request.method(), "GET");
    const params = new URL(request.url()).searchParams;
    const viewer = params.get("view");
    const version = params.get("version");
    const profile = structuredClone(data["/me/profile/draft"].profile);
    assert(["owner", "anyone", "event"].includes(viewer));
    assert.equal(version, "draft");
    assert.equal(params.has("event_id"), viewer === "event");
    profile.facts = profile.facts.filter(
      (row) => row.status === "confirmed" && row.audience === "public" && row.block === "cover",
    );
    const ids = new Set(profile.facts.map((row) => row.id));
    profile.layout.blocks = profile.layout.blocks.filter((row) =>
      row.factIds.every((id) => ids.has(id)),
    );
    profile.meta.view = viewer;
    profile.meta.draftVersion = data["/me/profile/draft"].draft_version;
    return route.fulfill({ json: { profile, viewer, version } });
  });
}

function storedProfile({ owner, event_id }) {
  const entries = ["地图", "设计", "折纸"].map((text, index) => ({
    text,
    kind: "me",
    id: index + 1,
  }));
  localStorage.setItem(
    "jiaoji-agent:profile:" + owner + (event_id ? ":" + event_id : ""),
    JSON.stringify({ conversationId: "sample", round: 3, entries }),
  );
  localStorage.setItem("jiaoji-onboarding-handoff:" + owner + ":sample", "local");
}

export async function prepareFilledProfile({ page, data, threads }, event_id = null) {
  const owner = data["/me"].id;
  threads.set("sample", { module: "profile", user_id: owner, event_id, reviewable: true });
  await page.addInitScript(storedProfile, { owner, event_id });
  const source = data["/profiles/shiori/page"].profile;
  const draft = data["/me/profile/draft"];
  data["/me/profile/draft"] = {
    ...draft,
    event: event_id ? { id: event_id, title: data["/events"].joined[0].title } : null,
    profile: { ...draft.profile, layout: source.layout, facts: source.facts },
  };
  await preparePreview(page, data);
}
