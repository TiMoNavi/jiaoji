import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createApp } from "@jiaoji/server";
import { expect, it, vi } from "vitest";
import { skillChart } from "../src/charts";
import { createDiscovery } from "../src/discovery";
import { createDiscoveryModule } from "../src/discovery/routes";
import { createMatchTools } from "../src/tools";
import { guarded, query } from "./fixtures/authorized-dialogue";
import { recorded } from "./fixtures/recorded";

const blocked = { code: "forbidden" };
const origin = "https://demo.invalid";

it("只关闭本场画像，已发布者仍能找人。未发布者不拿到本场已关闭的跳转", async () => {
  const { s, discover, team, service } = recorded();
  s.entrances = { profile: false };
  expect((await discover()).items).toContainEqual(expect.objectContaining({ kind: "person" }));
  await expect(team()).resolves.toMatchObject({ event_id: s.eventId });
  s.published = false;
  const result = await discover().catch((error) => error);
  expect(result).toMatchObject(blocked);
  expect(JSON.stringify(result)).not.toMatch(/publish_profile|from=find|entrances/);
  expect(await service.precompute(s.eventId, s.actor, new AbortController().signal)).toBeNull();
});

it("关闭找人时，发现、星球、队伍、反馈、提问和来源凭据都不再可用，也不读画像", async () => {
  const { s, discover, rows, sources, policy } = recorded();
  await discover();
  const recommendation_id = rows[0]!.recommendationId;
  const chat = vi.fn(async () => ({ content: "不应调用" }));
  const service = createDiscovery({ ...policy, chat });
  const { app } = createApp([createDiscoveryModule(service, async () => s.actor, origin)]);
  s.entrances = { people: false };
  sources.profiles.matchEvidence.mockClear();
  const path = "/api/match/events/" + s.eventId;
  const team = "/teams/" + s.team.activity_id + "/" + s.team.target_id + "/people";
  for (const suffix of ["/discover", "/planet", "/planet?review=" + s.target, team]) {
    const res = await app.request(path + suffix);
    expect(res.status).toBe(403);
    expect(await res.text()).not.toMatch(/entrances|recommendation_id|profile/);
  }
  const post = (action: string, data: unknown) =>
    app.request(path + "/recommendations/" + recommendation_id + "/" + action, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  expect((await post("reaction", { reaction: "known" })).status).toBe(403);
  expect((await post("question", { ids: [s.target], question: "擅长什么" })).status).toBe(403);
  expect(
    await service.source({
      user_id: s.actor,
      event_id: s.eventId,
      target_id: s.target,
      recommendation_id,
    }),
  ).toEqual({ available: false, proof: null });
  expect(await service.precompute(s.eventId, s.actor, new AbortController().signal)).toBeNull();
  expect(sources.profiles.matchEvidence).not.toHaveBeenCalled();
  expect(chat).not.toHaveBeenCalled();
});

it("排序或出卡过程中关闭，不写推荐记录，连空的推荐页也不交付", async () => {
  const { s, claim, save, discover } = recorded();
  claim.mockImplementationOnce(async () => {
    s.entrances = { people: false };
    return { ids: [s.target], unavailable: false };
  });
  await expect(discover()).rejects.toMatchObject(blocked);
  s.entrances = undefined;
  claim.mockImplementationOnce(async () => {
    s.entrances = { people: false };
    return { ids: [], unavailable: false };
  });
  await expect(discover()).rejects.toMatchObject(blocked);
  expect(save).not.toHaveBeenCalled();
});

it("关闭找人后，旧对话、直达详情、图表和工具都拒绝，普通活动问答不读取人员", async () => {
  const { s, app, data, match, owner, sources, policy, sessions, visible, chat } = guarded(
    {} as Db,
  );
  s.entrances = { people: false };
  const members = vi.spyOn(data, "members");
  const info = await match.eventInfo(owner);
  expect(info).toMatchObject({ title: s.event.title });
  expect(info).not.toHaveProperty("discoverable_count");
  expect(info).not.toHaveProperty("phase_goal");
  expect(members).not.toHaveBeenCalled();
  const url = "/api/match/people/" + s.target + "?event_id=" + s.eventId;
  for (const suffix of [
    "",
    "&conversation=" + owner.conversationId,
    "&recommendation_id=" + randomUUID(),
  ])
    expect((await app.request(url + suffix)).status).toBe(404);
  const tool = createMatchTools(match).find((t) => t.auditName === "match.find")!;
  const emitUi = vi.fn(async () => randomUUID());
  const result = await tool.run({ ...owner, turn: 1 }, { query }, { emitUi });
  expect(result).toMatchObject({ error: expect.stringContaining("找人") });
  const chart = {
    kind: "event" as const,
    event_id: s.eventId,
    conversation_id: owner.conversationId,
  };
  await expect(skillChart(policy, { user_id: s.actor, chart }, sessions)).rejects.toMatchObject(
    blocked,
  );
  expect(await visible([], false)).toBe(false);
  expect(emitUi).not.toHaveBeenCalled();
  expect(chat).not.toHaveBeenCalled();
  expect(sources.profiles.matchEvidence).not.toHaveBeenCalled();
});

it("关闭找人仍能收来信，但必须逐次验证同场同人的授权", async () => {
  const { s, app, data, policy, sources } = guarded({} as Db);
  s.entrances = { people: false, profile: false };
  const { page } = await sources.profiles.matchPage({ pub_no: s.other.pub_no });
  data.profile = async () => ({ id: s.target, name: "乔木", page });
  const incomingSource = vi.fn(async (): Promise<{ sender_id: string | null }> => ({
    sender_id: s.target,
  }));
  policy.sources.contact = { incomingSource };
  const url =
    "/api/match/people/" + s.target + "?event_id=" + s.eventId + "&grant_id=" + randomUUID();
  expect((await app.request(url)).status).toBe(200);
  expect(incomingSource).toHaveBeenCalledTimes(2);
  incomingSource
    .mockResolvedValueOnce({ sender_id: s.target })
    .mockResolvedValue({ sender_id: null });
  expect((await app.request(url)).status).toBe(404);
});

it("读取活动信息时中途关闭找人，不交付此前取得的推荐人数", async () => {
  const { s, data, owner, match } = guarded({} as Db);
  const original = data.members;
  data.members = async (...args) => {
    s.entrances = { people: false };
    return original(...args);
  };
  await expect(match.eventInfo(owner)).rejects.toThrow("失效");
  expect(await match.eventInfo(owner)).not.toHaveProperty("discoverable_count");
});

it("读取来信前先核对凭据，第二次取需求时撤回也不返回旧卡片", async () => {
  const { s, app, data, policy, sources, evidence } = guarded({} as Db);
  const { page } = await sources.profiles.matchPage({ pub_no: s.other.pub_no });
  data.profile = async () => ({ id: s.target, name: "乔木", page });
  let authorized = false;
  const incomingSource = vi.fn(async () => ({ sender_id: authorized ? s.target : null }));
  policy.sources.contact = { incomingSource };
  const url =
    "/api/match/people/" + s.target + "?event_id=" + s.eventId + "&grant_id=" + randomUUID();
  expect((await app.request(url)).status).toBe(404);
  expect(sources.profiles.matchEvidence).not.toHaveBeenCalled();
  authorized = true;
  evidence.mockResolvedValueOnce(s.needs).mockImplementationOnce(async () => {
    authorized = false;
    return s.needs;
  });
  const response = await app.request(url);
  expect(response.status).toBe(404);
  expect(await response.text()).not.toContain("室内");
  expect(evidence).toHaveBeenCalledTimes(2);
  expect(incomingSource).toHaveBeenCalledTimes(3);
});

it.each(["关闭名单", "撤销管理员"])(
  "全场图表最后复核账号和曝光时%s，不返回旧统计",
  async (change) => {
    const { s, policy, sources, sessions, owner, journal } = guarded({} as Db);
    vi.spyOn(journal, "session").mockResolvedValue([]);
    vi.spyOn(journal, "excluded").mockResolvedValue(new Set());
    let manager = change === "撤销管理员";
    let visibility = manager ? "organizer" : "members";
    const gates = sources.events.gates.getMockImplementation()!;
    sources.events.gates.mockImplementation(async () => {
      const result = await gates();
      result.events[0]!.people_visibility = visibility;
      return result;
    });
    policy.sources.signups.membership = async () => ({
      member: {
        event_id: s.eventId,
        state: "active",
        role: "member",
        duties: manager ? ["admin"] : [],
        joined_at: null,
      },
    });
    const reviewExposure = vi.fn(async () => {
      visibility = "organizer";
      manager = false;
      return new Set([s.target]);
    });
    reviewExposure.mockResolvedValueOnce(new Set([s.target]));
    Object.assign(policy, { reviewExposure });
    const chart = {
      kind: "event" as const,
      event_id: s.eventId,
      conversation_id: owner.conversationId,
    };
    await expect(skillChart(policy, { user_id: s.actor, chart }, sessions)).rejects.toMatchObject(
      blocked,
    );
    expect(reviewExposure).toHaveBeenCalledTimes(2);
  },
);

const changes = [
  { action: "本人移出", index: 0, removed: true },
  { action: "本人再次入场", index: 0, removed: false },
  { action: "对方移出", index: 1, removed: true },
  { action: "对方再次入场", index: 1, removed: false },
];
type Change = (typeof changes)[number];

function changeAdmission(
  { members }: ReturnType<typeof recorded>["s"],
  { index, removed }: Change,
) {
  if (removed) members.splice(index, 1);
  else members[index]!.admission_id = randomUUID();
}

it.each(changes.flatMap((change) => ["发现", "组队", "星球"].map((page) => ({ ...change, page }))))(
  "$page 保存推荐后发生$action，不交付旧姓名、头像或推荐编号",
  async (change) => {
    const { s, service, policy, save, discover, team } = recorded();
    Object.assign(policy, { reviewExposure: async () => new Set([s.target]) });
    const write = save.getMockImplementation()!;
    save.mockImplementationOnce(async (rows) => {
      const result = await write(rows);
      changeAdmission(s, change);
      return result;
    });
    const read =
      change.page === "星球"
        ? () => service.planet(s.actor, s.eventId)
        : change.page === "组队"
          ? team
          : discover;
    await expect(read()).rejects.toMatchObject({ code: "conflict" });
    expect(save).toHaveBeenCalledTimes(1);
  },
);

it("推荐日志保存时其他无关成员重进，不影响当前可见卡片", async () => {
  const { s, discover, save } = recorded();
  const unrelated = { id: randomUUID(), admission_id: randomUUID(), role: "member" };
  s.members.push(unrelated);
  const write = save.getMockImplementation()!;
  save.mockImplementationOnce(async (rows) => {
    const result = await write(rows);
    unrelated.admission_id = randomUUID();
    return result;
  });
  expect((await discover()).items).toContainEqual(expect.objectContaining({ kind: "person" }));
  expect(save).toHaveBeenCalledTimes(1);
});

it.each(changes)("全场图表最后确认曝光期间$action，不显示旧统计", async (change) => {
  const { s, policy, sessions, owner, journal } = guarded({} as Db);
  vi.spyOn(journal, "session").mockResolvedValue([]);
  vi.spyOn(journal, "excluded").mockResolvedValue(new Set());
  const reviewExposure = vi
    .fn(async () => {
      changeAdmission(s, change);
      return new Set([s.target]);
    })
    .mockResolvedValueOnce(new Set([s.target]));
  Object.assign(policy, { reviewExposure });
  const chart = {
    kind: "event" as const,
    event_id: s.eventId,
    conversation_id: owner.conversationId,
  };
  const request = skillChart(policy, { user_id: s.actor, chart }, sessions);
  await expect(request).rejects.toMatchObject({ code: "conflict" });
  expect(reviewExposure).toHaveBeenCalledTimes(2);
});
