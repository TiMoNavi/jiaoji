import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { newBlockId, newFactId, ProfileData, type ConfirmedSummary } from "@jiaoji/schema";
import { publishProfile } from "../src/publish-request";
import { requestSummaries, sourcesForReview } from "../src/summary";
import { projectTier } from "../src/views/projection";
import type { DraftView } from "../src/use-draft";

const accountId = randomUUID();
const eventId = randomUUID();
const target = { accountId, draftVersion: 8, eventId };
const id = newFactId();
const source = "我画了地图，负责路线标注。";
const selected = { fact_id: id, rev: 3, text: "负责路线标注" };
const owner = { handle: "paper-boat", displayName: "苏楠" };

function profile(view = "owner") {
  return ProfileData.parse({
    owner,
    schemaVersion: 2,
    meta: { draftVersion: 8, view },
    facts: [
      {
        id,
        block: "experience",
        text: source,
        role: "evidence",
        status: "confirmed",
        rev: 3,
        source: { kind: view === "owner" ? "user_edit" : "withheld" },
        data: { title: "校园地图", details: [source] },
      },
    ],
    layout: {
      template: "manual",
      blocks: [{ id: newBlockId(), type: "experience", factIds: [id] }],
    },
  });
}

afterEach(() => vi.unstubAllGlobals());

it("只从同一账号、版号和公开栏目读取有起草与引用许可的经历", () => {
  const draft = { owner_id: accountId, draft_version: 8, profile: profile() } as DraftView;
  const available = [{ id, rev: 3, source }];
  expect(sourcesForReview(draft, target)).toEqual(available);
  expect(sourcesForReview(draft, { ...target, accountId: randomUUID() })).toEqual([]);
  expect(sourcesForReview(draft, { ...target, draftVersion: 9 })).toEqual([]);
  draft.profile.layout.blocks[0]!.hidden = true;
  expect(sourcesForReview(draft, target)).toEqual([]);
  draft.profile.layout.blocks[0]!.hidden = false;
  draft.profile.facts[0]!.aiUse = ["build"];
  expect(sourcesForReview(draft, target)).toEqual([]);
});

it("向助手只提交编号和版本，每批最多 24 条，返回后每项默认未选中", async () => {
  const originals = Array.from({ length: 25 }, () => ({ id: newFactId(), rev: 3, source }));
  const send = vi.fn(async (_url: string, request: RequestInit) => {
    const body = JSON.parse(String(request.body));
    expect(request.signal).toBeInstanceOf(AbortSignal);
    expect(body.event_id).toBe(eventId);
    expect(body.owner_id).toBe(accountId);
    expect(String(request.body)).not.toContain(source);
    const items = body.fact_ids.map((fact_id: string) => ({ ...selected, fact_id }));
    return Response.json({ draft_version: 8, items });
  });
  vi.stubGlobal("fetch", send);
  const result = await requestSummaries(target, originals, new AbortController().signal);
  expect(send).toHaveBeenCalledTimes(2);
  expect(result).toHaveLength(25);
  expect(result.every((item) => !item.chosen && item.source === source)).toBe(true);
  expect(
    send.mock.calls.map(([, request]) => JSON.parse(String(request.body)).fact_ids.length),
  ).toEqual([24, 1]);
});

it.each([{ text: "我画了八张地图" }, { rev: 8 }, { fact_id: newFactId() }])(
  "返回短句错版、错人或没有原文时不交付 %o",
  async (patch) => {
    vi.stubGlobal("fetch", async () =>
      Response.json({ draft_version: 8, items: [{ ...selected, ...patch }] }),
    );
    await expect(
      requestSummaries(target, [{ id, rev: 3, source }], new AbortController().signal),
    ).rejects.toThrow();
  },
);

it("取消后迟到的短句不覆盖本人的发布选择", async () => {
  const controller = new AbortController();
  vi.stubGlobal("fetch", async () => {
    controller.abort();
    return Response.json({ draft_version: 8, items: [selected] });
  });
  await expect(
    requestSummaries(target, [{ id, rev: 3, source }], controller.signal),
  ).rejects.toThrow();
});

it("只在卡片预览叠加本人勾选的同版短句，完整画像、分享和简卡不被改写", () => {
  const info = { ...owner, version: 8, eventId };
  const page = profile("event");
  const card = (confirmed: ConfirmedSummary[]) =>
    projectTier({ ...info, tier: "card", confirmed }, page);
  const timeline = (detail: string) => ({ card: { timeline: [{ title: "校园地图", detail }] } });
  expect(card([])).toMatchObject(timeline("我画了地图"));
  expect(card([selected])).toMatchObject(timeline(selected.text));
  expect(card([{ ...selected, rev: 2 }])).toMatchObject(timeline("我画了地图"));
  expect(card([{ ...selected, text: "我得了一等奖" }])).toMatchObject(timeline("我画了地图"));
  for (const tier of ["manual", "brief", "share"] as const) {
    const current = tier === "share" ? profile("anyone") : page;
    const view = projectTier({ ...info, tier, confirmed: [selected] }, current);
    expect(JSON.stringify(view)).not.toContain("cardSummary");
  }
  expect(page.facts[0]).not.toHaveProperty("cardSummary");
});

it("同一批勾选断线重试复用编号，删改短句换号，浏览器存储不留短句原文", async () => {
  const data = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    setItem: (key: string, value: string) => data.set(key, value),
    getItem: (key: string) => data.get(key) ?? null,
    removeItem: (key: string) => data.delete(key),
  });
  const send = vi.fn(
    async (_url: string, _request: RequestInit) => new Response(null, { status: 503 }),
  );
  vi.stubGlobal("fetch", send);
  const other = { ...selected, fact_id: newFactId() };
  for (const confirmedSummaries of [
    [selected, other],
    [other, selected],
    [selected],
    [{ ...selected, text: "我画了地图" }],
    [],
  ]) {
    await expect(
      publishProfile({ ...target, publicPage: false, confirmedSummaries }),
    ).rejects.toThrow();
    expect([...data.values()].join("")).not.toMatch(/地图|路线|confirmed_summaries/);
  }
  const bodies = send.mock.calls.map(([, request]) => JSON.parse(String(request.body)));
  expect(bodies.every((body) => body.owner_id === accountId)).toBe(true);
  expect(bodies[0]).toEqual(bodies[1]);
  expect(bodies[0].confirmed_summaries).toHaveLength(2);
  expect(new Set(bodies.map((body) => body.request_id)).size).toBe(4);
  expect(bodies[4]).not.toHaveProperty("confirmed_summaries");
});
