import { randomUUID } from "node:crypto";
import { it, expect } from "vitest";
import { PROFILE_INTERNAL, PublishProfileInput } from "@jiaoji/schema";

const viewer_id = randomUUID();
const event_id = randomUUID();
const user_id = randomUUID();
const fact = { id: "f_abcd2345", role: "interest", block: "interests", text: "周六常玩飞盘" };
const entry = { user_id, pub_no: 3, rank: [fact], cite: [{ ...fact, tags: ["飞盘"] }] };
const viewer = { viewer_published: true, viewer_consented: false };

it("批量查证据只接收本场和读者标识，不接受伪造授权或读者身份", () => {
  const request = { event_id, viewer_id, ids: Array.from({ length: 300 }, () => randomUUID()) };
  const { input } = PROFILE_INTERNAL.matchEvidence;
  expect(input.parse(request)).toEqual(request);
  expect(input.safeParse({ ...request, viewer_consented: true }).success).toBe(false);
  expect(input.safeParse({ ...request, role: "organizer" }).success).toBe(false);
});

it("可引用证据仅带有限的事实内容，不能附原始材料、需要或联系", () => {
  const { output } = PROFILE_INTERNAL.matchEvidence;
  const response = (item: unknown) => ({ ...viewer, people: [item] });
  expect(output.parse(response(entry))).toEqual(response(entry));
  for (const extra of [
    { data: { private: "示例资料" } },
    { source: { kind: "interview", turn: 3 } },
    { role: "seek" },
    { block: "seeking" },
    { block: "contact" },
  ]) {
    const invalid = { ...entry, cite: [{ ...fact, ...extra }] };
    expect(output.safeParse(response(invalid)).success).toBe(false);
  }
});

it("推荐详情只凭当前场次、双方编号和发布号读取，不能省掉版本", () => {
  const { input } = PROFILE_INTERNAL.matchPage;
  const pair = { event_id, viewer_id, user_id };
  expect(input.safeParse(pair).success).toBe(false);
  expect(input.safeParse({ ...pair, pub_no: 0 }).success).toBe(false);
  expect(input.safeParse({ ...pair, pub_no: 3 }).success).toBe(true);
});

it("旧发布请求默认不开外链，带请求号的新版发布核对本人确认的草稿号", () => {
  const body = { public_page: true, request_id: randomUUID(), draft_version: 9 };
  expect(PublishProfileInput.parse({})).toEqual({ public_page: false });
  expect(PublishProfileInput.parse(body)).toEqual(body);
  expect(PublishProfileInput.safeParse({ ...body, draft_version: -1 }).success).toBe(false);
});

it("活动首页只看本人进度，不能借进度接口查看草稿或推荐设置", () => {
  const { input, output } = PROFILE_INTERNAL.home;
  expect(input.safeParse({ user_id, viewer_id }).success).toBe(false);
  for (const state of ["empty", "draft", "published"]) {
    expect(output.parse({ state })).toEqual({ state });
    expect(output.safeParse({ state, user_id }).success).toBe(false);
  }
  expect(output.safeParse({ state: "confirmed" }).success).toBe(false);
});

it("供给可在排序与引用证据中同时带资源分类，不能用分类代替证据或给兴趣标价", () => {
  const { output } = PROFILE_INTERNAL.matchEvidence;
  const offer = {
    ...fact,
    role: "offer",
    block: "offers",
    text: "我能提供配色建议",
    category: "skill",
  };
  const parse = (item: unknown) =>
    output.safeParse({ ...viewer, people: [{ ...entry, rank: [item], cite: [item] }] }).success;
  expect(parse(offer)).toBe(true);
  expect(parse({ ...offer, category: "unknown" })).toBe(false);
  expect(parse({ ...offer, role: "interest" })).toBe(false);
  expect(parse({ ...offer, text: "" })).toBe(false);
});

it("读者发布号和候选人授权修订可与早期替身共存，不能明文传授权时间或协议", () => {
  const { output } = PROFILE_INTERNAL.matchEvidence;
  const digest = "a".repeat(64);
  const result = { ...viewer, viewer_pub_no: 2, people: [{ ...entry, consent_revision: digest }] };
  expect(output.parse(result)).toEqual(result);
  expect(output.parse({ ...viewer, people: [entry] })).toEqual({ ...viewer, people: [entry] });
  for (const viewer_pub_no of [0, -1, 1.1, "2"]) {
    expect(output.safeParse({ ...result, viewer_pub_no }).success).toBe(false);
  }
  for (const consent_revision of ["default-on-publish", digest.slice(1), digest.toUpperCase()]) {
    expect(output.safeParse({ ...result, people: [{ ...entry, consent_revision }] }).success).toBe(
      false,
    );
  }
});
