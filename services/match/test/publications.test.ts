import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { recorded } from "./fixtures/recorded";
import { fact } from "./fixtures/evidence-input";

function fixture() {
  const state = recorded();
  const { s } = state;
  const [reader, author] = s.members.map(({ id, admission_id }) => ({ user_id: id, admission_id }));
  if (!reader || !author) throw Error("找人样例缺少双方入场");
  const member = { event_id: s.eventId, user_id: s.actor };
  return { ...state, reader, author, member };
}

it("逐次按允许的入场范围问发布状态，不能拿推荐授权或场外公开名单代替", async () => {
  const { reader, author, sources, discover, member } = fixture();
  const { activities, profiles } = sources;
  const outsider = { user_id: randomUUID(), admission_id: randomUUID() };
  activities.publicationTargets.mockResolvedValue({ targets: [reader, author, outsider] });
  profiles.publishedUserIds
    .mockResolvedValueOnce({
      ids: [reader.user_id, author.user_id, outsider.user_id],
      public_ids: [],
    })
    .mockResolvedValueOnce({ ids: [reader.user_id], public_ids: [author.user_id] });
  await discover();
  expect(activities.publicationTargets).toHaveBeenCalledWith(member);
  expect(profiles.publishedUserIds).toHaveBeenCalledTimes(2);
  expect(profiles.publishedUserIds).toHaveBeenCalledWith({ ids: [reader.user_id, author.user_id] });
  expect(activities.cards).toHaveBeenNthCalledWith(1, { ...member, published: [reader, author] });
  expect(activities.cards).toHaveBeenNthCalledWith(2, { ...member, published: [reader] });
});

it("已换入场的作者不再核对，读者已换入场时停止读取板块", async () => {
  const { reader, author, sources, discover, member } = fixture();
  const { activities, profiles } = sources;
  activities.publicationTargets.mockResolvedValue({
    targets: [reader, { ...author, admission_id: randomUUID() }],
  });
  await discover();
  expect(profiles.publishedUserIds).toHaveBeenCalledWith({ ids: [reader.user_id] });
  expect(activities.cards).toHaveBeenCalledWith({ ...member, published: [reader] });
  activities.publicationTargets.mockResolvedValue({
    targets: [{ ...reader, admission_id: randomUUID() }],
  });
  await expect(discover()).rejects.toMatchObject({ code: "conflict" });
  expect(activities.cards).toHaveBeenCalledTimes(2);
});

it("队伍只查本人，不取项目作者，也不把多回的编号带给板块", async () => {
  const { reader, author, sources, team, s, member } = fixture();
  const { activities, profiles } = sources;
  profiles.publishedUserIds.mockResolvedValue({
    ids: [reader.user_id, author.user_id],
    public_ids: [],
  });
  await team();
  expect(activities.publicationTargets).not.toHaveBeenCalled();
  expect(profiles.publishedUserIds).toHaveBeenCalledWith({ ids: [reader.user_id] });
  expect(activities.teamContext).toHaveBeenCalledWith({
    ...member,
    activity_id: s.team.activity_id,
    team_id: s.team.target_id,
    published: [reader],
  });
});

it.each(["discover", "team"] as const)(
  "推荐证据尚在，%s 仍会拒绝已撤回发布或失联的资料",
  async (mode) => {
    const state = fixture();
    const { activities, profiles } = state.sources;
    profiles.publishedUserIds.mockResolvedValueOnce({ ids: [], public_ids: [state.s.actor] });
    await expect(state[mode]()).rejects.toMatchObject({
      code: "forbidden",
      message: "请先发布我的画像，完成后再回来找人",
    });
    profiles.publishedUserIds.mockRejectedValueOnce(new Error("模拟发布服务故障"));
    await expect(state[mode]()).rejects.toMatchObject({ code: "unavailable" });
    expect(activities.cards).not.toHaveBeenCalled();
    expect(activities.teamContext).not.toHaveBeenCalled();
  },
);

async function delivered() {
  const state = fixture();
  await state.discover();
  const { member, rows, s } = state;
  const input = { ...member, target_id: s.target, recommendation_id: rows[0]!.recommendationId };
  return { ...state, input, source: state.service.source };
}

const denied = { available: false, proof: null };

it("逐项绑定原推荐归属与双方本次入场，交给入口的结果没有评分或依据", async () => {
  const { source, input, reader, author } = await delivered();
  expect(await source(input)).toEqual({
    available: true,
    proof: {
      ...input,
      requester_admission_id: reader.admission_id,
      target_admission_id: author.admission_id,
    },
  });
  for (const key of Object.keys(input))
    expect(await source({ ...input, [key]: randomUUID() })).toEqual(denied);
  expect(await source({ ...input, user_id: input.target_id, target_id: input.user_id })).toEqual(
    denied,
  );
});

it.each([0, 1])("核对方向途中第 %i 方退场重入，不能签发旧推荐凭据", async (index) => {
  const { source, input, s, evidence } = await delivered();
  evidence.mockImplementationOnce(async () => {
    s.members[index]!.admission_id = randomUUID();
    return s.needs;
  });
  expect(await source(input)).toEqual(denied);
});

it("同一发布版仅撤回推荐所用的依据，仍有其他可引用资料也不能交付凭据", async () => {
  const { s, sources, evidence, discover, rows, service, member } = fixture();
  const second = fact("参与过社区纸艺展览");
  s.other.rank.push(second);
  s.other.cite.push(second);
  const original = sources.profiles.matchEvidence.getMockImplementation()!;
  sources.profiles.matchEvidence.mockImplementation(async (input) =>
    structuredClone(await original(input)),
  );
  await discover();
  const query = { ...member, target_id: s.target, recommendation_id: rows[0]!.recommendationId };
  expect(await service.source(query)).toMatchObject({ available: true });
  evidence.mockImplementationOnce(async () => {
    s.other.cite = [second];
    return s.needs;
  });
  expect(await service.source(query)).toEqual(denied);
  expect(await service.source(query)).toEqual(denied);
});

it("核对期间发布状态撤回或查询失败，均不给入口推荐凭据", async () => {
  const { source, input, s, evidence, sources } = await delivered();
  const logged = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    sources.profiles.matchEvidence.mockRejectedValueOnce(new Error("上游暂不可用"));
    expect(await source(input)).toEqual(denied);
    expect(logged.mock.calls).toEqual([["暂时无法核对推荐来源，请稍后重新申请"]]);
  } finally {
    logged.mockRestore();
  }
  evidence.mockImplementationOnce(async () => {
    s.people = [s.me];
    return s.needs;
  });
  expect(await source(input)).toEqual(denied);
});
