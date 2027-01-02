import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { MatchEventInfoOutput, MatchBrowseOutput, MatchFindOutput } from "@jiaoji/schema";
import { dialogue, dialogueState, owner, findArgs, browseArgs } from "./fixtures/dialogue-service";
import { happening, scenes } from "./fixtures/match-context";

it("找人、浏览、活动事实和追问都按服务端时段，页面和模型不靠本机时间猜测", async () => {
  const { service, state, sent } = dialogue();
  const target = state.cards[0]!.userId;
  const expected = {
    current_phase: "build",
    phase_label: "开发",
    phase_goal: "技术求助与交流",
    phase_version: 3,
    phase_gap: false,
    template_id: "hackathon",
  };
  const found = await service.find(owner, findArgs);
  expect(found.event).toMatchObject(expected);
  expect(found.status).toBe("ok");
  const browse = await service.browse(owner, browseArgs);
  expect(browse.event).toMatchObject(expected);
  const info = await service.eventInfo(owner);
  expect(info).toMatchObject({ ...expected, registered_count: 1234, discoverable_count: 1 });
  expect(MatchEventInfoOutput.safeParse(info).success).toBe(true);
  expect(MatchBrowseOutput.safeParse(browse).success).toBe(true);
  expect(MatchFindOutput.safeParse(found).success).toBe(true);
  await expect(service.askAbout(owner, [target], "他有何经验？")).resolves.toMatchObject({
    grounded: true,
  });
  expect(sent.map((request) => request.label)).toEqual([
    "意图理解",
    "需求推理",
    "批量评估",
    "推荐文案",
    "文案核对",
    "追问回答",
    "文案核对",
  ]);
  for (const item of sent) {
    expect(item.user).toContain("技术求助与交流");
    expect(item.user).toContain("解难");
    expect(item.user).not.toMatch(/认识参赛者|不发给模型的大厅|UNUSED-CODE/u);
  }
});

it("同一个会话再次进入时读取新的时段，时间空隙内不显示上一段", async () => {
  const { state, service, sent } = dialogue();
  const first = await service.find(owner, findArgs);
  expect(first.event).toMatchObject({ current_phase: "build" });
  state.event = happening(scenes[3]!);
  const start = sent.length;
  const second = await service.find(owner, findArgs);
  expect(second.event).toMatchObject({
    current_phase: "demo",
    phase_label: "路演",
    phase_version: 4,
  });
  expect(sent.slice(start).every((request) => request.user.includes("作品作者"))).toBe(true);
  state.event.phase_gap = true;
  const gap = await service.browse(owner, browseArgs);
  expect(gap.event).toMatchObject({ phase_gap: true });
  expect(gap.event?.current_phase).toBeUndefined();
  expect(JSON.stringify(gap.event)).not.toContain("看项目、找合作");
});

it("活动读取失败或返回错场时关闭找人入口，不能降级到无上下文", async () => {
  for (const event of [null, { ...happening(scenes[1]!), id: randomUUID() }]) {
    const state = dialogueState();
    state.event = event;
    const { service, sent } = dialogue(state);
    await expect(service.find(owner, findArgs)).rejects.toThrow(/活动/u);
    await expect(service.browse(owner, browseArgs)).rejects.toThrow(/活动/u);
    await expect(
      service.askAbout(owner, [state.cards[0]!.userId], "这位做过什么？"),
    ).rejects.toThrow(/活动/u);
    expect(sent).toHaveLength(0);
    expect(state.memberReads).toBe(0);
  }
});

it("旧测试没有活动读取器或只有展示摘要，保留入口但不读自述", async () => {
  for (const includeEvent of [true, false]) {
    const state = dialogueState();
    state.cards[0]!.eventId = "seed";
    state.viewer = null;
    state.event = {
      title: "导览分享会",
      description: "导览的交流",
      profile: { phases: [], audience: "导览从业者", match_goals: ["体验导览"] },
    } as never;
    const { service, sent } = dialogue(state, includeEvent);
    const result = await service.find(owner, { ...findArgs, about_me: "禁止代入的未发布自述" });
    expect(result.status).toBe("ok");
    if (includeEvent) expect(result.event?.title).toBe("导览分享会");
    else expect(result.event).toBeNull();
    expect(JSON.stringify(sent)).not.toMatch(/禁止代入|自我介绍/u);
  }
});

it("场内范围由当前签到和队伍数据决定，未开板块时不查全场替代", async () => {
  const { state, service, sent } = dialogue();
  state.pool = null;
  await expect(service.find(owner, { ...findArgs, scope: "checked_in" })).rejects.toThrow(/签到/u);
  state.pool = [];
  await expect(service.find(owner, { ...findArgs, scope: "no_team" })).rejects.toThrow(/范围/u);
  expect(sent).toHaveLength(0);
  state.pool = [state.cards[0]!.userId];
  await expect(service.find(owner, { ...findArgs, scope: "no_team" })).resolves.toMatchObject({
    status: "ok",
  });
});
