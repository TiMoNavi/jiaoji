import { expect, it, vi } from "vitest";
import { findDraft, type CreationDraftInput, type DraftDescription } from "@jiaoji/schema";
import { createCreationDrafter, maskDraftContacts } from "../src";
import { verifyCreation } from "../src/creation-draft/verify";

function response(value: unknown) {
  return Response.json({
    usage: { prompt_tokens: 15, completion_tokens: 9 },
    choices: [{ message: { content: JSON.stringify(value) }, finish_reason: "stop" }],
  });
}

function model(value: unknown) {
  const onUsage = vi.fn();
  const send = vi.fn(async (_url: string | Request | URL, _init?: RequestInit) => response(value));
  const run = createCreationDrafter({
    model: "sample",
    key: "",
    baseUrl: "https://draft.invalid",
    fetch: send,
    onUsage,
  });
  return { run, onUsage, send };
}

it("活动文案可起草，地点、费用、时间与名额不允许模型补造", async () => {
  const { run, send } = model({
    title: "纸桥工坊",
    keywords: ["折纸", "共创"],
    kind: "custom",
    location: "市中心",
    fee: "免费",
    capacity: "50",
    starts_at: "明天",
    description: "活动地点在未来城。",
    notes: "其他",
  });
  const result = await run({ id: "event", idea: "想办一次纸桥体验" });
  expect(result.fields).toEqual([
    { key: "title", value: "纸桥工坊", origin: "ai" },
    { key: "keywords", value: "折纸、共创", origin: "ai" },
    { key: "kind", value: "custom", origin: "ai" },
  ]);
  expect(send).toHaveBeenCalledTimes(1);
});

it("队伍和作品都能保留完整的本人原话，不采用模型的来源说明、分工、效果或状态", async () => {
  const idea = "想做个转弯手环。进展和效果：在大厅试了 8 次。还没上线。";
  const { run } = model({
    title: "转弯手环",
    tagline: "我独立完成的手环",
    summary: "成功提升了 50%",
    progress: "在大厅试了 8 次",
    gaps: "场地",
    contributions: [{ description: "写代码" }],
    origin: "said",
    quote: "上线",
  });
  const progress = "在大厅试了 8 次";
  expect((await run({ id: "project", idea })).fields).toEqual([
    { key: "title", value: "转弯手环", origin: "ai" },
    { key: "progress", value: progress, quote: progress, origin: "said" },
  ]);
  const team = model({
    name: "转弯手环队",
    idea: "用触觉提示方向",
    recruiting: "小禾负责供电",
    progress: "上线",
    gaps: ["外壳", "供电"],
  });
  const result = await team.run({ id: "team", idea: idea + "还缺谁：外壳、供电。" });
  expect(result.fields).toEqual([
    { key: "name", value: "转弯手环队", origin: "ai" },
    { key: "idea", value: "用触觉提示方向", origin: "ai" },
    { key: "gaps", value: "外壳、供电", origin: "said", quote: "外壳、供电" },
  ]);
});

it("取材和回包逐项去掉跨行联系方式，保留正常文字、换行和选择项", async () => {
  const { run, send } = model({
    name: "纸桥小组",
    idea: "邮箱 bridge@\nexample.invalid",
    progress: "还在试做",
    recruiting: "微信\nbridge_demo",
  });
  const idea =
    "想做模型。\n还在试做。\n微信\tbridge_demo，电话 138\n00000000，邮箱 bridge@\nexample.invalid。";
  const choices = [{ key: "focus", value: "想做的事" }];
  const result = await run(
    { id: "team", idea, choices },
    { event_brief: "已有介绍", own_publication: "未经本人勾选", linked_team: "不在取材范围" },
  );
  const body = JSON.parse(String(send.mock.calls[0]![1]?.body)) as {
    messages: { content: string }[];
  };
  const input = body.messages[1]!.content;
  expect(input).toContain("已有介绍");
  expect(input).toContain("想做的事");
  expect(input).toContain("想做模型。\\n还在试做。");
  expect(input).not.toMatch(/bridge|example\.invalid|138|00000000|未经本人|不在取材范围/);
  expect(result.fields.map((f) => f.key)).toEqual(["name", "progress"]);
  expect(maskDraftContacts("纸桥\n9:00–12:00\n收工")).toBe("纸桥\n9:00–12:00\n收工");
});

it("无效声明、未列出的选择、假冒事实和多余资料均不能发出模型请求", async () => {
  const { run, send } = model({});
  const focus = { key: "focus", value: "想做的事" };
  const invalid: CreationDraftInput[] = [
    { id: "unknown", idea: "折纸" },
    { id: "project", idea: "折纸", use_own_profile: true },
    { id: "team", idea: "折纸", choices: [{ key: "progress", value: "已上线" }] },
    { id: "team", idea: "折纸", choices: [{ key: "focus", value: "已上线" }] },
    { id: "team", idea: "折纸", choices: [focus, focus] },
  ];
  for (const input of invalid) await expect(run(input)).rejects.toThrow();
  await expect(run({ ...invalid[0]!, profiles: [] } as CreationDraftInput)).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
});

it("未经核对的返回只重写一次，逐次记录用量，网络异常、取消和超时不重发", async () => {
  const { run, send, onUsage } = model({});
  const input = { id: "team", idea: "想做纸桥" };
  await expect(run(input)).rejects.toMatchObject({ code: "upstream_failed" });
  expect(send).toHaveBeenCalledTimes(2);
  expect(onUsage).toHaveBeenCalledTimes(2);
  expect(onUsage).toHaveBeenCalledWith({ id: "team", model: "sample", prompt: 15, completion: 9 });
  send.mockRejectedValueOnce(new Error("上游私有错误文本"));
  await expect(run(input)).rejects.toThrow(/直接自己填/);
  await expect(run(input, {}, { signal: AbortSignal.abort() })).rejects.toMatchObject({
    code: "upstream_failed",
  });
  expect(send).toHaveBeenCalledTimes(3);
  expect(onUsage).toHaveBeenCalledTimes(2);
});

it("文案中不能夹带承诺、他人分工或把团队原型升格为个人成果", async () => {
  const idea = "我们做了个纸桥原型。还没上线。";
  for (const text of [
    "提供食宿",
    "欢迎参与，提供餐饮",
    "小王编写代码",
    "小王写代码",
    "个人独立完成",
    "产品正式上线",
    "期待参加，老师到场指导",
  ]) {
    const { run } = model({ title: "纸桥交流", description: text });
    const result = await run({ id: "event", idea });
    expect(result.fields).toEqual([{ key: "title", origin: "ai", value: "纸桥交流" }]);
  }
  const literal = model({ title: "纸桥交流", description: "提供食宿" });
  const result = await literal.run({ id: "event", idea: "纸桥交流会。提供食宿。" });
  expect(result.fields.at(-1)).toEqual({
    key: "description",
    origin: "said",
    value: "提供食宿",
    quote: "提供食宿",
  });
});

const folding = "想分享纸桥的折法";
it.each(["event", "team", "project"])("%s 名称不能凭空加身份、署名或机构背书", (id) => {
  const spec = findDraft(id)!;
  for (const title of [
    "王教授谈纸桥",
    "陈博士纸桥课",
    "城市大学联合出品",
    "桥梁研究院特邀",
    "林老师的折纸课",
    "纸桥·周宁主讲",
    "纸桥分享人林小河",
    "纸桥—孟青领衔",
    "专家教你折桥",
    "资深工程师谈桥",
    "周工程师教你折桥",
    "纸桥讲解人林小河",
    "星河科技大力支持",
    "星河科技联合策划",
    "宋摄影师的纸桥",
    "纸桥宣讲人陈晓",
    "星河科技鼎力支持",
    "星河科技共同筹办",
    "山谷基金会冠名",
    "湖畔协会协办",
    "星河工作室独家支持",
    "桥梁研究院",
    "纸桥由星河赞·助",
    "王 教\u200b授谈纸桥",
    "Dr Chen Paper Bridge",
  ]) {
    expect(verifyCreation(spec, folding, { title, name: title }), title).toBeUndefined();
  }
});

it("标签和正文不借普通句式加署名，背景资料和模型自报原话都不能充当依据", async () => {
  const { run } = model({
    title: "纸桥工坊",
    keywords: ["创意", "陶院士"],
    subtitle: "分享夏讲师的折法",
    description: "一起学习林老师的折法",
    origin: "said",
    quote: "陶院士",
  });
  const result = await run({ id: "event", idea: folding });
  expect(result.fields).toEqual([{ key: "title", value: "纸桥工坊", origin: "ai" }]);
  const team = model({ name: "折纸社", idea: "分享星河集团出品" });
  const draft = await team.run({ id: "team", idea: folding }, { event_brief: "分享星河集团出品" });
  expect(draft.fields).toEqual([{ key: "name", value: "折纸社", origin: "ai" }]);
});

it("只按本人完整原话保留身份和机构，不能从未确认的邀请中截取讲者", () => {
  const spec = findDraft("event")!;
  const title = "王教授谈纸桥";
  const keywords = "折纸、王教授";
  const description = "城市大学联合出品";
  const source = `活动名：${title}。关键词：${keywords}。${description}。`;
  const candidate = { title, description, keywords };
  expect(verifyCreation(spec, source, candidate)?.fields).toEqual(
    Object.entries(candidate).map(([key, value]) => ({ key, value, quote: value, origin: "said" })),
  );
  expect(verifyCreation(spec, "还没确认是否请王教授谈纸桥。", { title })).toBeUndefined();
  const invitation = "周工程师教你折桥";
  expect(
    verifyCreation(spec, `还没确认是否请${invitation}。`, { title: invitation }),
  ).toBeUndefined();
  expect(verifyCreation(spec, `${invitation}。`, { title: invitation })?.fields).toEqual([
    { key: "title", value: invitation, origin: "said", quote: invitation },
  ]);
});

it.each(["纸桥漫谈", "大学生折纸夜", "星河工作室", "纸桥实验室", "Dream Bridge"])(
  "仍可建议普通创意名和标签 %s",
  (title) => {
    const keywords = ["手作", title];
    expect(verifyCreation(findDraft("event")!, folding, { title, keywords })?.fields).toEqual([
      { key: "title", value: title, origin: "ai" },
      { key: "keywords", value: keywords.join("、"), origin: "ai" },
    ]);
  },
);

it("普通的分享主题和分开的关键词不构成署名", () => {
  const candidate = {
    title: "灵感讲堂",
    keywords: ["创意分享", "人物速写"],
    description: "一起分享人工智能",
  };
  const result = verifyCreation(findDraft("event")!, "聊聊创作", candidate);
  expect(result?.fields.map((field) => field.value)).toEqual([
    candidate.title,
    candidate.description,
    candidate.keywords.join("、"),
  ]);
});

it("一句话、简介与进展都不能从否定、条件和时间里截出肯定说法", async () => {
  for (const [idea, claim] of [
    ["尚未投入使用", "投入使用"],
    ["尚未\n投入使用", "投入使用"],
    ["周末如果通过测试才会投入使用。", "投入使用"],
    ["进展和效果：下周计划试用", "计划试用"],
    ["这是团队的原型", "客户正在使用"],
    ["已经做出模型", "用户遍布全国"],
    ["街角项目", "欢迎体验，客户正在使用"],
  ] as const) {
    const { run } = model({ title: "街角模型", tagline: claim, summary: claim, progress: claim });
    const draft = await run({ id: "project", idea });
    expect(draft.fields).toEqual([{ key: "title", value: "街角模型", origin: "ai" }]);
  }
  const { run } = model({ title: "街角模型", summary: "欢迎大家参与", progress: "下周计划试用" });
  const draft = await run({ id: "project", idea: "进展和效果：下周计划试用。" });
  expect(draft.fields.slice(1)).toEqual([
    { key: "summary", value: "欢迎大家参与", origin: "ai" },
    { key: "progress", value: "下周计划试用", quote: "下周计划试用", origin: "said" },
  ]);
});

it("保留本人带标签的完整原话和末尾句号，不能错用其他字段或转述私密备注", async () => {
  const idea =
    "想办一场纸艺交流夜。活动名：星灯工坊。一句话介绍：把夜空折进纸灯。活动简介：带一张彩纸来，和大家一起折一盏星星灯。关键词：纸艺、星灯、交流。";
  const copy = model({
    title: "星灯工坊",
    description: "擅自承诺免费食宿",
    subtitle: "把夜空折进纸灯。",
    keywords: "纸艺、星灯、交流",
  });
  const fields = (await copy.run({ id: "event", idea })).fields;
  expect(fields.map((f) => f.value)).toEqual([
    "星灯工坊",
    "把夜空折进纸灯。",
    "带一张彩纸来，和大家一起折一盏星星灯。",
    "纸艺、星灯、交流",
  ]);
  expect(
    fields.every((f) => f.origin === "said" && f.value === f.quote && idea.includes(f.value)),
  ).toBe(true);
  const project = model({
    title: "雨滴",
    summary: "推广到全国",
    progress: "目前只有纸面原型，尚未上线。",
  });
  const input =
    "项目简介：在纸上画出雨滴，用疏密表达心情。进展和效果：目前只有纸面原型，尚未上线。";
  const result = await project.run({ id: "project", idea: input });
  expect(result.fields.slice(1).map((f) => f.value)).toEqual([
    "在纸上画出雨滴，用疏密表达心情。",
    "目前只有纸面原型，尚未上线。",
  ]);
  const privateInput = "项目简介：私密备注不外传。进展和效果：微信 bridge_example。";
  expect((await project.run({ id: "project", idea: privateInput })).fields).toHaveLength(1);
});

it("有本人标签时否定原句优先，截断后不能作为新邀请通过", async () => {
  const run = model({ title: "星灯工坊", description: "欢迎大家参与", subtitle: "一起交流" }).run;
  const idea = "活动简介：暂不欢迎大家参与。一句话介绍：等场地确认后再交流。";
  const result = await run({ id: "event", idea });
  expect(result.fields.slice(1)).toEqual([
    { key: "subtitle", origin: "said", value: "等场地确认后再交流", quote: "等场地确认后再交流" },
    {
      key: "description",
      origin: "said",
      value: "暂不欢迎大家参与。",
      quote: "暂不欢迎大家参与。",
    },
  ]);
  const uncertain = await run({ id: "event", idea: "暂不欢迎大家参与。" });
  expect(uncertain.fields.some((f) => f.key === "description")).toBe(false);
  const ambiguous = await run({ id: "event", idea: "活动简介：暂不开放。活动简介：下月再说。" });
  expect(ambiguous.fields.some((f) => f.key === "description")).toBe(false);
});

it.each(["欢迎大家参与！", "欢迎大家参与!", "欢迎大家参与。", "欢迎大家参与", "欢迎 大家参与！"])(
  "普通口述中的否定不能通过改标点或空格变成邀请 %s",
  async (description) => {
    const { run } = model({ title: "星灯工坊", description, subtitle: description });
    const idea = "暂 不 欢迎 大家 参与。";
    const draft = await run({ id: "event", idea });
    expect(draft.fields).toEqual([{ key: "title", value: "星灯工坊", origin: "ai" }]);
  },
);

it("同一宿主新增说明可仅采用新声明的字段，手填字段和旁支字段不写入", () => {
  const spec: DraftDescription = {
    id: "sample_intro",
    host: "event",
    title: "讲者介绍",
    target: "prepare_event",
    next: "预览",
    fields: [
      {
        key: "title",
        label: "主题",
        length: 24,
        control: "line",
        policy: "suggest",
        required: true,
      },
      { key: "subtitle", label: "讲者", length: 10, control: "line", policy: "manual" },
    ],
    sources: ["idea"],
    questions: [],
  };
  const result = verifyCreation(spec, "分享纸桥", {
    title: "纸桥分享",
    subtitle: "虚构讲者",
    location: "未提及",
  });
  expect(result).toEqual({
    id: spec.id,
    fields: [{ key: "title", value: "纸桥分享", origin: "ai" }],
  });
});
