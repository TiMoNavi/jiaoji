import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { sampleChart } from "./chart-harness";
import {
  paper,
  model,
  text,
  userId,
  eventId,
  conversationId,
  channel,
  response,
} from "./people-tool-channel";

it("先记候选本人编号并复查，才向模型和缓存交付。标题、卡片和推荐批次编号不入记录", async () => {
  const { ask, call, matches, rememberPeople, cache, sequence } = await channel("match.find");
  const people = [paper];
  const run_id = randomUUID();
  const card = { tool: "ui.show_people", args: { run_id, people, title: "纸桥工坊" } };
  call.mockResolvedValue(response({ people, summary: text, run_id }, [card]));
  const answer = await ask({ query: "纸桥演示" });
  expect(answer.isError).toBe(false);
  expect(rememberPeople).toHaveBeenCalledWith(conversationId, userId, eventId, [paper.id]);
  expect(sequence).toEqual(["check", "save", "check", "card"]);
  expect(matches.sessionVisible).toHaveBeenLastCalledWith({
    session_id: conversationId,
    user_id: userId,
    event_id: eventId,
    expected_ids: [paper.id],
    require_history: true,
  });
  expect(cache.join("")).toContain(paper.name);
  expect(answer.content[0]?.text).toContain(text);
});

it("浏览只有模型文字也要记录，复看时不能因为没发人物卡而丢掉候选", async () => {
  const { ask, call, rememberPeople, sequence } = await channel("match.browse");
  call.mockResolvedValue(response({ people: [paper, model], total: 2 }));
  expect((await ask()).isError).toBe(false);
  expect(rememberPeople).toHaveBeenCalledWith(conversationId, userId, eventId, [
    paper.id,
    model.id,
  ]);
  expect(sequence).toEqual(["check", "save", "check"]);
});

it("只给模型返回同一批人选的名字、核对过的理由和获准原话，取得依据后不能再把原话写进选择题", async () => {
  const { ask, call, cache, choice } = await channel("match.find");
  const people = [
    {
      ...paper,
      evidence: "我调试过室内定位。",
      tags: ["小组"],
      reason: "改写短句",
      recommendation_id: randomUUID(),
    },
  ];
  const args = { people, run_id: randomUUID() };
  call.mockResolvedValue(response(args, [{ tool: "ui.show_people", args }]));
  const result = await ask();
  const body = JSON.parse(result.content[0]!.text);
  expect(body.conclusion.facts).toEqual([
    { name: paper.name, quote: people[0]!.evidence, why: "改写短句", partial: false },
  ]);
  expect(JSON.stringify(body)).not.toMatch(/小组|recommendation_id/);
  expect(JSON.stringify(body)).not.toContain(paper.id);
  expect(
    (await choice({ question: "另写一遍原话", options: [{ label: "甲" }, { label: "乙" }] }))
      .isError,
  ).toBe(true);
  expect(cache.join("")).not.toContain("另写一遍原话");
  expect(cache.join("")).toContain("已搜索合适的人");
});

it("只要一侧的姓名、原话、简介或匹配程度不同就拒绝，不能把网页内容当作引用授权", async () => {
  const { ask, call, cache } = await channel("match.find");
  const run_id = randomUUID();
  const card = { tool: "ui.show_people", args: { people: [paper], run_id } };
  for (const extra of [
    { name: "别人" },
    { evidence: "另一个人的原话" },
    { tagline: "另一份简介" },
    { fit: "weak" },
  ]) {
    call.mockResolvedValue(response({ people: [{ ...paper, ...extra }], run_id }, [card]));
    expect((await ask()).isError).toBe(true);
  }
  expect(cache.join("")).not.toContain("ui.directive");
});

it("找人时名单、顺序和批次必须与实际交付的简卡完全一致", async () => {
  const { ask, call, cache } = await channel("match.find");
  const people = [paper, model];
  const run_id = randomUUID();
  const card = { tool: "ui.show_people", args: { people, run_id } };
  for (const raw of [
    { people },
    { people, run_id: randomUUID() },
    { people: [model, paper], run_id },
  ]) {
    call.mockResolvedValue(response(raw, [card]));
    expect((await ask()).isError).toBe(true);
  }
  expect(cache.join("")).not.toContain("ui.directive");
});

it("并发读图只交付一次，拿到原话后不能再发选择题，下一轮仍可提问", async () => {
  const { ask, choice, call, cache, renew } = await channel("ui.show_skills");
  const args = { kind: "event", event_id: eventId, conversation_id: conversationId };
  const options = [{ label: "甲" }, { label: "乙" }];
  expect((await choice({ question: "想看哪方面？", options })).isError).toBe(false);
  call.mockResolvedValue(response({ delivered: true }, [{ tool: "ui.show_skills", args }]));
  const results = await Promise.all([ask({ kind: "event" }), ask({ kind: "event" })]);
  expect(results.filter((item) => !item.isError)).toHaveLength(1);
  expect(
    cache.filter((row) => row.includes("ui.directive") && row.includes("ui.show_skills")),
  ).toHaveLength(1);
  expect((await choice({ question: "1人做过收音", options })).isError).toBe(true);
  expect(cache.join("")).not.toContain("收音");
  await renew();
  expect((await choice({ question: "还有其他想法吗？", options })).isError).toBe(false);
});

it.each(["match.get_person", "match.introduce", "ui.open_person", "activity.person"])(
  "未出现过的人不能用 %s 直接查询",
  async (tool) => {
    const { ask, call, history } = await channel(tool);
    history.expected_ids.push(paper.id);
    history.require_history = true;
    expect((await ask({ id: model.id })).isError).toBe(true);
    expect(call).not.toHaveBeenCalled();
  },
);

it.each([
  "match.ask_about",
  "match.compare",
  "ui.show_people",
  "ui.compare_people",
  "match.feedback",
])("%s 多个目标中有一人未出现也不允许", async (tool) => {
  const { ask, call, history } = await channel(tool);
  history.expected_ids.push(paper.id);
  history.require_history = true;
  expect((await ask({ ids: [paper.id, model.id] })).isError).toBe(true);
  expect(call).not.toHaveBeenCalled();
});

it("之前交付且当前仍可见的目标可以查活动轨迹", async () => {
  const { ask, call, history } = await channel("activity.person");
  history.expected_ids.push(paper.id);
  history.require_history = true;
  const result = await ask({ id: paper.id });
  expect(result.isError).toBe(false);
  expect(result.content[0]?.text).toContain(text);
  expect(call).toHaveBeenCalledTimes(1);
});

it.each(["withdrawn", "storage", "unknown", "lost"])(
  "工具返回时发生异常（%s）不向模型或事件流透露内容",
  async (reason) => {
    const { ask, call, matches, cache, rememberPeople } = await channel("match.find");
    const people = [paper];
    const run_id = randomUUID();
    call.mockResolvedValue(
      response({ people, summary: text, run_id }, [
        { tool: "ui.show_people", args: { people, run_id } },
      ]),
    );
    if (reason === "withdrawn")
      matches.sessionVisible
        .mockResolvedValueOnce({ visible: true })
        .mockResolvedValue({ visible: false });
    if (reason === "storage") rememberPeople.mockRejectedValue(new Error(text));
    if (reason === "lost") rememberPeople.mockResolvedValue(undefined);
    if (reason === "unknown")
      call.mockResolvedValue(response({ people: [{ id: "旧编号", name: paper.name }] }));
    const result = await ask({ query: "工坊" });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result) + cache.join("")).not.toContain(text);
    expect(JSON.stringify(result) + cache.join("")).not.toContain(paper.name);
  },
);

it("候选夹和草稿只可重开已经交付过的成员，漏核草稿编号也会拒绝", async () => {
  const { ask, history, call, cache } = await channel("ui.show_shortlist");
  history.expected_ids.push(paper.id);
  history.require_history = true;
  const drafts = [{ person_id: model.id, draft_id: randomUUID(), note: text }];
  call.mockResolvedValue(
    response({ delivered: true }, [
      { tool: "ui.show_shortlist", args: { people: [paper], drafts } },
    ]),
  );
  expect((await ask()).isError).toBe(true);
  expect(cache.join("")).not.toContain(text);
});

it("人员复验依赖缺失时不执行找人工具", async () => {
  const { ask, call } = await channel("match.find", true);
  expect((await ask({ query: "纸桥" })).isError).toBe(true);
  expect(call).not.toHaveBeenCalled();
});

it("全场图给模型计数和原话，只给缓存引用，不要求先推荐或带出名单", async () => {
  const { ask, call, history, rememberPeople, cache } = await channel("ui.show_skills");
  const args = { kind: "event", event_id: eventId, conversation_id: conversationId };
  call.mockResolvedValue(response({ delivered: true }, [{ tool: "ui.show_skills", args }]));
  const answer = await ask({ kind: "event" });
  expect(answer.isError).toBe(false);
  const output = JSON.stringify(answer.content);
  expect(output).toContain("我做过收音");
  expect(output).not.toMatch(/person_id|fact_id|木桥|directive_id/);
  expect(cache.join("")).not.toContain("收音");
  expect(rememberPeople).not.toHaveBeenCalled();
  expect(history).toEqual({ expected_ids: [], require_history: false });
  expect(cache.join("")).toContain("ui.show_skills");
  expect(cache.join("")).not.toContain(paper.id);
  expect((await ask({ kind: "person", person_id: paper.id })).isError).toBe(true);
  expect(call).toHaveBeenCalledTimes(1);
});

it.each(["审核期间撤回", "原话不可读", "范围不一致"])(
  "全场图%s时，没有依据或结论流出",
  async (why) => {
    const { ask, call, matches, cache, enabled } = await channel("ui.show_skills");
    const args = { kind: "event" as const, event_id: eventId, conversation_id: conversationId };
    call.mockResolvedValue(response({ delivered: true }, [{ tool: "ui.show_skills", args }]));
    if (why === "审核期间撤回") enabled.pop();
    if (why === "原话不可读") matches.skillChart.mockRejectedValue(new Error("收音"));
    if (why === "范围不一致")
      matches.skillChart.mockResolvedValue(sampleChart({ ...args, kind: "person" }, userId));
    const answer = await ask({ kind: "event" });
    expect(answer.isError).toBe(true);
    expect(JSON.stringify(answer) + cache.join("")).not.toMatch(/收音|木桥|ui.directive/);
  },
);

it("已明确全场范围时，个人和对照工具不能抢先消耗本轮的图表机会", async () => {
  const { ask, call, cache, history } = await channel("ui.show_skills", false, { kind: "event" });
  history.require_history = true;
  history.expected_ids = [paper.id];
  const data = { directive_id: randomUUID(), tool: "ui.show_people", args: { people: [paper] } };
  cache.push(JSON.stringify({ type: "ui.directive", data }));
  const args = { kind: "event", event_id: eventId, conversation_id: conversationId };
  call.mockResolvedValue(response({ delivered: true }, [{ tool: "ui.show_skills", args }]));
  const results = await Promise.all([
    ask({ kind: "person", position: 1 }),
    ask({ kind: "pair", position: 1 }),
    ask({ kind: "event" }),
  ]);
  expect(results.map((result) => result.isError)).toEqual([true, true, false]);
  expect(call).toHaveBeenCalledTimes(1);
  expect(call.mock.calls[0]?.[0].input).toEqual({ kind: "event" });
});

it("图表委派在调用助手前锁定已选的人和类型，不能换成其他有权查看的人", async () => {
  const expected = { kind: "pair" as const, person_id: model.id };
  const { ask, call, cache, history } = await channel("ui.show_skills", false, expected);
  history.require_history = true;
  history.expected_ids = [paper.id, model.id];
  const data = {
    directive_id: randomUUID(),
    tool: "ui.show_people",
    args: { people: [paper, model] },
  };
  cache.push(JSON.stringify({ type: "ui.directive", data }));
  const args = { ...expected, event_id: eventId, conversation_id: conversationId };
  call.mockResolvedValue(response({ delivered: true }, [{ tool: "ui.show_skills", args }]));
  for (const wrong of [
    { kind: "event" },
    { kind: "pair", position: 1 },
    { kind: "pair", person_id: paper.id },
    { kind: "person", position: 2 },
  ])
    expect((await ask(wrong)).isError).toBe(true);
  expect(call).not.toHaveBeenCalled();
  expect(cache.join("")).not.toContain('"tool":"ui.show_skills","args"');
  expect((await ask({ kind: "pair", position: 2 })).isError).toBe(false);
  expect(call).toHaveBeenCalledTimes(1);
  expect(call.mock.calls[0]?.[0].owner).not.toHaveProperty("expectedChart");
});

it("按最后已交付一批的顺序定位，越界或工具私自换人被拦下", async () => {
  const { ask, call, cache, history } = await channel("ui.show_skills");
  history.require_history = true;
  history.expected_ids = [paper.id, model.id];
  expect((await ask({ kind: "person", person_id: model.id })).isError).toBe(true);
  expect(call).not.toHaveBeenCalled();
  for (const people of [[paper, model], [model]]) {
    const data = { directive_id: randomUUID(), tool: "ui.show_people", args: { people } };
    cache.push(JSON.stringify({ type: "ui.directive", data }));
  }
  const args = {
    kind: "pair",
    person_id: model.id,
    event_id: eventId,
    conversation_id: conversationId,
  };
  call.mockResolvedValue(response({ delivered: true }, [{ tool: "ui.show_skills", args }]));
  expect((await ask({ kind: "pair", position: 2 })).isError).toBe(true);
  expect(call).not.toHaveBeenCalled();
  expect((await ask({ kind: "pair", position: 1 })).isError).toBe(false);
  expect(call).toHaveBeenCalledWith(
    expect.objectContaining({ input: { kind: "pair", person_id: model.id } }),
  );
  expect((await ask({ kind: "pair", person_id: paper.id })).isError).toBe(true);
  expect((await ask({ kind: "pair", position: 1, count: 5 })).isError).toBe(true);
});

it("没有找到人也保留时段复核要求，业务报错不冒充一次已交付的查询", async () => {
  const { ask, call, rememberPeople, matches, cache } = await channel("match.find");
  call.mockResolvedValueOnce(response({ error: "无法查询" }));
  expect((await ask()).isError).toBe(false);
  expect(JSON.parse(cache.at(-1)!).data.ok).toBe(false);
  expect(rememberPeople).not.toHaveBeenCalled();
  call.mockResolvedValueOnce(response({ status: "empty", people: [] }));
  expect((await ask()).isError).toBe(false);
  expect(rememberPeople).toHaveBeenCalledWith(conversationId, userId, eventId, []);
  expect(matches.sessionVisible).toHaveBeenLastCalledWith(
    expect.objectContaining({
      expected_ids: [],
      require_history: true,
    }),
  );
});
