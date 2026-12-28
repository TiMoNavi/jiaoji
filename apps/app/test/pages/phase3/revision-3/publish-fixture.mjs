import assert from "node:assert/strict";
import {
  PublishProfileInput,
  StoryDraftInput,
  StoryDrafts,
  storyDraftPath,
  Uuid,
} from "@jiaoji/schema";
import { origin } from "../backend.mjs";
import { intercept } from "../checklist-api.mjs";
import { freeze, interestId, refresh, scenario } from "../checklist-state.mjs";

// docs/phase-3/revision-3-drafts.md 的三条公开虚构样本。卡片只取一条经历，
// 把取自后半句的样本排在最前，避免默认首分句恰好和勾选后的短句一样。
export const stories = [
  {
    id: "f_STAGEAAC",
    rev: 3,
    title: "地方戏曲口述史",
    text: "我整理了访谈中的地方戏曲片段，给剧场的老录音做了口述史转写。",
    summary: "给剧场的老录音做了口述史转写",
  },
  {
    id: "f_STAGEAAA",
    rev: 1,
    title: "街口纸模",
    text: "我做了街口的凸点纸模，邀请了三组邻居试走后又调整了转角高度。",
    summary: "我做了街口的凸点纸模",
  },
  {
    id: "f_STAGEAAB",
    rev: 2,
    title: "社区菜园",
    text: "在社区菜园做了一套雨水收集装置。我负责画水箱和接管的安装图。",
    summary: "在社区菜园做了一套雨水收集装置",
  },
];

const draftPath = "/api" + storyDraftPath;
export const unavailable = "这次没有写好卡片短句，可以重新起草或直接用原文发布。";

function project({ id, rev, title, text }) {
  return {
    id,
    rev,
    block: "projects",
    role: "evidence",
    status: "confirmed",
    source: { kind: "user_edit" },
    audience: "event",
    aiUse: ["build", "match_rank", "match_cite"],
    text,
    data: { title, description: text },
  };
}

function summary({ id, rev, summary }) {
  return { fact_id: id, rev, text: summary };
}

export async function sample() {
  const state = await scenario("return", new Map());
  const { profile } = state.draft;
  const interest = profile.facts.find((fact) => fact.id === interestId);
  assert(interest);
  profile.facts = [interest, ...stories.map(project)];
  refresh(state);
  // 已经做过推荐选择的虚构老成员。此次核对短句时不需要另写账号设置。
  state.member["/api/account/consents"].consents = [{ purpose: "match", revokedAt: null }];
  state.attempts = 0;
  state.expectedErrors = 0;
  return state;
}

function draft(state, body, expected) {
  const { draft_version } = state.draft;
  assert.deepEqual(StoryDraftInput.parse(body), body);
  assert.deepEqual(body, {
    event_id: state.eventId,
    draft_version,
    fact_ids: stories.map((row) => row.id),
  });
  state.attempts++;
  if (expected === "unavailable") {
    state.expectedErrors++;
    return { status: 503, json: { error: { code: "unavailable", message: unavailable } } };
  }
  assert.equal(expected, "draft");
  return { json: StoryDrafts.parse({ draft_version, items: stories.map(summary) }) };
}

function publish(state, body, selected) {
  assert(Array.isArray(selected), "没有点击发布，不能写入画像");
  assert.deepEqual(PublishProfileInput.parse(body), body);
  const chosen = selected.map(summary).sort((a, b) => a.fact_id.localeCompare(b.fact_id));
  const request_id = Uuid.parse(body.request_id);
  assert(!state.publications.some((item) => item.request_id === request_id));
  assert.deepEqual(body, {
    request_id,
    draft_version: state.draft.draft_version,
    public_page: false,
    ...(chosen.length ? { confirmed_summaries: chosen } : {}),
  });
  state.publications.push(body);
  return { json: freeze(state, false) };
}

function respond(state, request) {
  const url = new URL(request.url());
  assert.equal(url.origin, origin);
  assert.equal(request.method(), "POST");
  const expected = state.expected;
  state.expected = undefined;
  const body = request.postDataJSON();
  if (url.pathname === draftPath) {
    assert.equal(url.search, "");
    return draft(state, body, expected);
  }
  assert.equal(url.pathname, "/api/me/profile/publish");
  assert.equal(url.search, "?event_id=" + state.eventId);
  return publish(state, body, expected);
}

// 只排除本脚本主动返回的起草 503。页面异常和其他请求报错都要留下。
function watchErrors(page, state, errors) {
  page.on("console", (message) => {
    if (!state.expectedErrors || message.location().url !== origin + draftPath) return;
    if (message.type() !== "error" || !/^Failed to load resource: .*503\b/.test(message.text()))
      return;
    const index = errors.lastIndexOf("控制台错误 " + message.text().slice(0, 120));
    if (index < 0) return;
    errors.splice(index, 1);
    state.expectedErrors--;
  });
}

export async function routeSample(page, state, errors) {
  watchErrors(page, state, errors);
  await page.routeWebSocket(
    (url) =>
      url.origin !== origin.replace(/^http/, "ws") ||
      !/^\/(site-assets\/)?_next\/(webpack-)?hmr$/.test(url.pathname),
    async (socket) => {
      errors.push("拒绝与本机产品页无关的长连接");
      await socket.close();
    },
  );
  await intercept(page, state);
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    if (request.method() === "GET") return route.fallback();
    try {
      await route.fulfill(respond(state, request));
    } catch (error) {
      state.failure ??= error;
      await route.abort().catch(() => {});
    }
  });
}
