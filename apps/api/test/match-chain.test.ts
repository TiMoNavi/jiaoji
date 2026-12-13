import { UiDirective } from "@jiaoji/schema";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import {
  MemorySessions,
  createMatchModule,
  createMatchService,
  createMatchTools,
  createSeedMatchData,
} from "../src/match";
import type { ChatRequest } from "../src/match";
import { createUiTools } from "../src/mcp/ui";
import type { AgentTool, Delegation, ToolContext } from "../src/mcp/gateway";

const ids = {
  me: "00000000-0000-4000-8000-000000000001",
  mr: "00000000-0000-4000-8000-0000000000a1",
  algo: "00000000-0000-4000-8000-0000000000a2",
  design: "00000000-0000-4000-8000-0000000000a3",
};
const seed = {
  people: [
    {
      id: ids.mr,
      name: "林夏",
      tagline: "做 MR 和空间计算",
      tags: ["MR", "Unity"],
      facts: [
        {
          id: "f_mr1",
          role: "evidence",
          block: "awards",
          text: "全国一等奖（获奖作品：万象元伴 AI+MR 空间计算系统）",
        },
        {
          id: "f_mr2",
          role: "offer",
          block: "skills",
          text: "熟练运用 Unity、C#、Meta XR SDK 构建 MR 空间交互。联系我 13812345678",
        },
      ],
    },
    {
      id: ids.algo,
      name: "周衍",
      tagline: "算法",
      tags: ["算法"],
      facts: [
        {
          id: "f_al1",
          role: "evidence",
          block: "awards",
          text: "ICPC 全国邀请赛金奖，蓝桥杯全国二等奖",
        },
        { id: "f_al2", role: "offer", block: "skills", text: "擅长动态场景重建与视觉算法" },
      ],
    },
    {
      id: ids.design,
      name: "何晴",
      tagline: "设计",
      tags: ["设计"],
      facts: [
        {
          id: "f_de1",
          role: "offer",
          block: "skills",
          text: "产品设计与交互原型，做过三个获奖作品的视觉",
        },
      ],
    },
  ],
};

/** 按提示词里的标签回话的假模型；同时记录所有发给模型的内容，用来检查联系方式没有进去 */
function fakeChat() {
  const sent: ChatRequest[] = [];
  const chat = async (req: ChatRequest) => {
    sent.push(req);
    const text = req.user;
    const factsOf = (block: string) =>
      [...block.matchAll(/<fact id="([^"]+)"[^>]*>([^<]*)<\/fact>/gu)].map((m) => ({
        id: m[1]!,
        text: m[2]!,
      }));
    switch (req.label) {
      case "意图理解":
        return {
          content: JSON.stringify({
            status: "ok",
            intent: { goal: "找强力的 MR 队友拿奖", helpKind: "队友" },
          }),
        };
      case "需求推理":
        return {
          content: JSON.stringify([
            {
              id: "a1",
              label: "补你缺的",
              description: "有奖项的算法或设计队友",
              concepts: ["算法", "设计", "获奖"],
              criteria: [
                { id: "c1", text: "有可核对的获奖或成果", importance: "must" },
                { id: "c2", text: "技能能补上 MR 的短板", importance: "important" },
              ],
            },
          ]),
        };
      case "批量评估": {
        const candidates = [...text.matchAll(/<candidate id="([^"]+)">([\s\S]*?)<\/candidate>/gu)];
        return {
          content: JSON.stringify(
            candidates.map(([, alias, body]) => {
              const facts = factsOf(body!);
              const first = facts[0]!;
              return {
                candidate: alias,
                reasoning: "",
                fits: [
                  {
                    criterion: "c1",
                    level: 2,
                    facts: [first.id],
                    claim: "x",
                    quote: first.text.slice(0, 8),
                  },
                  {
                    criterion: "c2",
                    level: 2,
                    facts: [first.id],
                    claim: "x",
                    quote: first.text.slice(0, 8),
                  },
                ],
                credibility: {
                  level: 2,
                  facts: [first.id],
                  claim: "x",
                  quote: first.text.slice(0, 8),
                },
                opener: "",
              };
            }),
          ),
        };
      }
      case "推荐文案": {
        const ta = text.slice(text.indexOf("<ta>"));
        const first = factsOf(ta)[0]!;
        return {
          content: JSON.stringify({
            headline: "TA 有可核对的成果，正好补你的短板。",
            evidence: [{ fact: first.id, quote: first.text.slice(0, 8) }],
            caveat: "有获奖记录；具体分工聊了才知道。",
            opener: "看到你的作品，想聊聊组队。",
          }),
        };
      }
      case "文案核对":
        return { content: JSON.stringify({ unsupported: [] }) };
      case "追问回答":
        return { content: "TA 写了 Unity 和 Meta XR SDK，适合带你做 MR 的实现。" };
      case "自我介绍":
        return { content: JSON.stringify([{ role: "offer", text: "擅长做 MR" }]) };
      default:
        throw new Error(`未预期的调用：${req.label}`);
    }
  };
  return { chat, sent };
}

function setup(options: { unsupported?: boolean } = {}) {
  const { chat, sent } = fakeChat();
  const wrapped = options.unsupported
    ? async (req: ChatRequest) =>
        req.label === "文案核对" && req.user.includes("适合带你")
          ? { content: JSON.stringify({ unsupported: ["编造的说法"] }) }
          : chat(req)
    : chat;
  const sessions = new MemorySessions();
  const service = createMatchService({
    data: createSeedMatchData(seed as never),
    chat: wrapped,
    sessions,
    resolveEvent: async () => "e1",
    random: () => 0,
  });
  const directives: unknown[] = [];
  // 主分支的通用 ui 工具直接写事件流：用桩 Redis 接住，和 emitUi 的结果放在一起
  const redis = {
    eval: async (_script: string, eventOptions: { arguments: string[] }) => {
      const event = JSON.parse(eventOptions.arguments[0]!) as { type: string; data: unknown };
      if (event.type === "ui.directive") directives.push(event.data);
      return directives.length;
    },
  } as never;
  // 和 agent 运行时一样：模块自己提供的 ui 工具优先，通用的只补没有的
  const own = createMatchTools(service);
  const provided = new Set(own.map((t) => t.definition.name));
  const tools = new Map<string, AgentTool>(
    [...own, ...createUiTools(redis).filter((t) => !provided.has(t.definition.name))].map((t) => [
      t.definition.name,
      t,
    ]),
  );
  const owner: Delegation = {
    userId: ids.me,
    conversationId: "00000000-0000-4000-8000-0000000000c1",
    turn: 1,
  };
  const ctx: ToolContext = {
    async emitUi(directive) {
      const checked = UiDirective.parse({ ...directive, directive_id: "d1" });
      directives.push(checked);
      return "d1";
    },
  };
  const call = async (name: string, input: unknown) => {
    const tool = tools.get(name);
    if (!tool) throw new Error(`没有工具 ${name}`);
    // 测试里按路径读工具返回的 JSON，用宽松类型
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return tool.run(owner, input, ctx) as Promise<Record<string, any>>;
  };
  return { call, directives, sent, service, sessions, owner, tools };
}

describe("找人接入主链路：工具", () => {
  it("暴露 match.* 和 ui.* 工具，名称与契约一致", () => {
    const { tools } = setup();
    expect([...tools.keys()].toSorted()).toEqual(
      [
        "match_ask_about",
        "match_browse",
        "match_compare",
        "match_feedback",
        "match_find",
        "match_get_person",
        "match_introduce",
        "ui_ask",
        "ui_ask_choice",
        "ui_confirm_facts",
        "ui_focus_block",
        "ui_open_assessment",
        "ui_open_contact_settings",
        "ui_compare_people",
        "ui_open_person",
        "ui_request_upload",
        "ui_set_stage",
        "ui_show_need",
        "ui_show_people",
        "ui_show_preview",
        "ui_show_shortlist",
      ].toSorted(),
    );
  });

  it("match.find：服务端把简卡直接推进对话，联系方式不进模型也不进卡片", async () => {
    const { call, directives, sent } = setup();
    const result = await call("match_find", {
      query: "想找强力的、技能能和我匹配的队友，我的电话 13900001111",
      about_me: "我擅长做 MR，邮箱 a@b.com",
    });
    expect(result.status).toBe("ok");
    expect(result.people.length).toBeGreaterThan(0);
    expect(result.people[0]).toMatchObject({ angle: "补你缺的", fit: "direct" });
    expect(result.people.every((p: { reason?: string }) => p.reason)).toBe(true);
    expect(directives).toHaveLength(1);
    expect(directives[0]).toMatchObject({
      tool: "ui.show_people",
      args: { run_id: result.run_id },
    });
    const everything = JSON.stringify({ result, directives, sent });
    expect(everything).not.toMatch(/13812345678|13900001111|a@b\.com/u);
  });

  it("match.get_person：详情里是 TA 自己写的事实，联系方式已遮蔽；找过之后带逐条对照", async () => {
    const { call } = setup();
    const before = await call("match_get_person", { id: ids.mr });
    expect(before.coverage).toBeUndefined();
    expect(JSON.stringify(before)).not.toMatch(/13812345678/u);
    await call("match_find", { query: "找 MR 队友", about_me: "我擅长做 MR" });
    const after = await call("match_get_person", { id: ids.mr });
    expect(after.coverage?.length).toBeGreaterThan(0);
    expect(after.brief.reason).toBeTruthy();
    expect(
      await call("match_get_person", { id: "00000000-0000-4000-8000-00000000ffff" }),
    ).toMatchObject({
      error: expect.any(String),
    });
  });

  it("match.browse + ui.show_people：先看一批简卡，再挑几位展示；陌生的 id 不会生成卡片", async () => {
    const { call, directives } = setup();
    const list = await call("match_browse", { tag: "MR", limit: 8, offset: 0 });
    expect(list.total).toBe(1);
    expect(list.people[0].name).toBe("林夏");
    const shown = await call("ui_show_people", { ids: [ids.mr, ids.algo], title: "你问到的两位" });
    expect(shown).toEqual({ directive_id: "d1", delivered: true });
    expect(directives.at(-1)).toMatchObject({
      tool: "ui.show_people",
      args: { title: "你问到的两位", people: [{ name: "林夏" }, { name: "周衍" }] },
    });
    const none = await call("ui_show_people", { ids: ["00000000-0000-4000-8000-00000000ffff"] });
    expect(none.error).toBeTruthy();
    expect(directives).toHaveLength(1);
  });

  it("ui.open_person：在对话中间打开详情；ui.ask_choice：出选择题", async () => {
    const { call, directives } = setup();
    await call("ui_open_person", { id: ids.algo, focus: "f_al1" });
    expect(directives.at(-1)).toMatchObject({
      tool: "ui.open_person",
      args: { person: { name: "周衍" }, focus: "f_al1" },
    });
    await call("ui_ask_choice", {
      question: "接下来想怎么做？",
      options: [{ label: "再看看别的" }, { label: "我想认识第 1 位" }],
    });
    expect(directives.at(-1)).toMatchObject({
      tool: "ui.ask_choice",
      args: { question: "接下来想怎么做？", multi: false, allow_other: true },
    });
    await expect(
      call("ui_ask_choice", { question: "x", options: [{ label: "只有一个" }] }),
    ).rejects.toThrow();
  });

  it("match.ask_about / compare：回答由服务端写好并核对；核对不过退回 TA 自己写的原文", async () => {
    const ok = setup();
    expect(await ok.call("match_ask_about", { ids: [ids.mr], question: "擅长什么" })).toMatchObject(
      {
        grounded: true,
        answer: expect.stringContaining("Unity"),
      },
    );
    expect(await ok.call("match_compare", { ids: [ids.mr, ids.algo] })).toMatchObject({
      grounded: true,
    });
    const bad = setup({ unsupported: true });
    const fallback = await bad.call("match_ask_about", { ids: [ids.mr], question: "擅长什么" });
    expect(fallback.grounded).toBe(false);
    expect(fallback.answer).toContain("林夏");
    expect(fallback.answer).not.toMatch(/13812345678/u);
  });

  it("match.feedback：已认识的人不再出现；介绍只生成草稿并打开详情", async () => {
    const { call, directives } = setup();
    const first = await call("match_find", { query: "找 MR 队友" });
    const names = first.people.map((p: { id: string }) => p.id);
    expect(names).toContain(ids.mr);
    expect(
      await call("match_feedback", { run_id: first.run_id, kind: "known", ids: [ids.mr] }),
    ).toEqual({ ok: true });
    const second = await call("match_find", { query: "找 MR 队友" });
    expect(second.people.map((p: { id: string }) => p.id)).not.toContain(ids.mr);
    const draft = await call("match_introduce", { id: ids.algo, note: "想聊聊一起做 MR 项目" });
    expect(draft).toMatchObject({ status: "draft", note: "想聊聊一起做 MR 项目" });
    expect(directives.at(-1)).toMatchObject({
      tool: "ui.open_person",
      args: { person: { name: "周衍" }, intro_draft: { note: "想聊聊一起做 MR 项目" } },
    });
    expect(
      await call("match_feedback", {
        run_id: "00000000-0000-4000-8000-00000000ffff",
        kind: "swap",
      }),
    ).toMatchObject({
      error: expect.any(String),
    });
  });
});

describe("找人接入主链路：推荐侧的更多 ui 工具", () => {
  it("ui.compare_people：按这次找人的判断标准并排对比，没评过的格子为空", async () => {
    const { call, directives } = setup();
    await call("match_find", { query: "找 MR 队友", about_me: "我擅长做 MR" });
    const shown = await call("ui_compare_people", { ids: [ids.mr, ids.design], focus: "获奖" });
    expect(shown.delivered).toBe(true);
    const table = directives.at(-1) as {
      tool: string;
      args: { people: { name: string }[]; rows: { cells: unknown[] }[]; focus?: string };
    };
    expect(table.tool).toBe("ui.compare_people");
    expect(table.args.people.map((p) => p.name)).toEqual(["林夏", "何晴"]);
    expect(table.args.focus).toBe("获奖");
    expect(table.args.rows.length).toBeGreaterThan(0);
    expect(table.args.rows.every((r) => r.cells.length === 2)).toBe(true);
    expect(JSON.stringify(table)).not.toMatch(/13812345678/u);
    expect((await call("ui_compare_people", { ids: [ids.mr, ids.mr] })).error).toBeTruthy();
  });

  it("ui.show_need：展示这次理解的目标和判断标准；没找过时告诉 AI 先找", async () => {
    const { call, directives } = setup();
    expect((await call("ui_show_need", {})).error).toContain("match.find");
    const found = await call("match_find", { query: "找 MR 队友", about_me: "我擅长做 MR" });
    await call("ui_show_need", { run_id: found.run_id });
    expect(directives.at(-1)).toMatchObject({
      tool: "ui.show_need",
      args: {
        run_id: found.run_id,
        query: "找 MR 队友",
        goal: "找强力的 MR 队友拿奖",
        angles: [
          {
            label: "补你缺的",
            criteria: [
              { text: "有可核对的获奖或成果", importance: "must" },
              { text: "技能能补上 MR 的短板", importance: "important" },
            ],
          },
        ],
      },
    });
  });

  it("ui.show_shortlist：想认识的人和介绍草稿；换了对话就是空的", async () => {
    const { call, directives, owner, tools } = setup();
    await call("match_find", { query: "找 MR 队友", about_me: "我擅长做 MR" });
    await call("match_introduce", { id: ids.algo, note: "想聊聊一起做 MR" });
    await call("ui_show_shortlist", {});
    expect(directives.at(-1)).toMatchObject({
      tool: "ui.show_shortlist",
      args: {
        people: [{ name: "周衍" }],
        drafts: [{ person_id: ids.algo, note: "想聊聊一起做 MR" }],
      },
    });
    const elsewhere = { ...owner, conversationId: "00000000-0000-4000-8000-0000000000c9" };
    const ctx = { emitUi: async () => "x" };
    const empty = (await tools.get("ui_show_shortlist")!.run(elsewhere, {}, ctx)) as {
      delivered: boolean;
    };
    expect(empty.delivered).toBe(true);
  });
});

describe("找人接入主链路：REST 详情", () => {
  async function app() {
    const { service, call } = setup();
    await call("match_find", { query: "找 MR 队友", about_me: "我擅长做 MR" });
    const { app: hono } = createApp([
      createMatchModule(service, async (request) =>
        request.headers.get("authorization") === "Bearer ok" ? ids.me : null,
      ),
    ]);
    return hono;
  }
  const get = (path: string, token = "ok") =>
    new Request(`http://x/api${path}`, { headers: { authorization: `Bearer ${token}` } });

  it("点开简卡：返回详情，带这次对话里的逐条对照", async () => {
    const hono = await app();
    const conversation = "00000000-0000-4000-8000-0000000000c1";
    const response = await hono.request(
      get(`/match/people/${ids.mr}?conversation=${conversation}`),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const body = (await response.json()) as {
      brief: { name: string };
      facts: unknown[];
      coverage?: unknown[];
    };
    expect(body.brief.name).toBe("林夏");
    expect(body.facts.length).toBeGreaterThan(0);
    expect(body.coverage?.length).toBeGreaterThan(0);
    expect(JSON.stringify(body)).not.toMatch(/13812345678/u);
  });

  it("没登录 401；别人的对话读不到对照；不存在的人 404", async () => {
    const hono = await app();
    expect((await hono.request(get(`/match/people/${ids.mr}`, "no"))).status).toBe(401);
    const other = await hono.request(
      get(`/match/people/${ids.mr}?conversation=00000000-0000-4000-8000-0000000000c2`),
    );
    expect(((await other.json()) as { coverage?: unknown }).coverage).toBeUndefined();
    expect(
      (await hono.request(get("/match/people/00000000-0000-4000-8000-00000000ffff"))).status,
    ).toBe(404);
    expect((await hono.request(get("/match/people/not-a-uuid"))).status).toBe(400);
  });
});

describe("找人接入主链路：经过 MCP 网关", () => {
  it("委派有效时，match_find 的卡片作为 ui.directive 进入这一轮的事件流；无委派被拒绝", async () => {
    const { tools } = setup();
    const { createGateway, delegate } = await import("../src/mcp/gateway");
    const store = new Map<string, string>();
    const events: { type: string; data: Record<string, unknown> }[] = [];
    const redis = {
      get: async (key: string) => store.get(key) ?? null,
      set: async (key: string, value: string) => void store.set(key, value),
      del: async (key: string) => void store.delete(key),
      eval: async (_script: string, options: { arguments: string[] }) => {
        events.push(JSON.parse(options.arguments[0]!));
        return events.length;
      },
    } as never;
    const audits: string[] = [];
    const gateway = createGateway(
      redis,
      {
        audit: async (_run: string, _seq: number, name: string, ok: boolean) =>
          void audits.push(`${name}:${ok}`),
      } as never,
      "secret",
      [...tools.values()],
    );
    const runId = "00000000-0000-4000-8000-0000000000d1";
    const rpc = (name: string, args: unknown) =>
      new Request("http://x/match", {
        method: "POST",
        headers: {
          authorization: "Bearer secret",
          "x-run-id": runId,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      });
    const refused = await gateway.request(rpc("match_find", { query: "找 MR 队友" }));
    expect(((await refused.json()) as { result: { isError: boolean } }).result.isError).toBe(true);
    await delegate(redis, runId, {
      userId: ids.me,
      conversationId: "00000000-0000-4000-8000-0000000000c1",
      turn: 1,
    });
    const response = await gateway.request(
      rpc("match_find", { query: "找 MR 队友", about_me: "我擅长做 MR" }),
    );
    const body = (await response.json()) as {
      result: { isError?: boolean; content: { text: string }[] };
    };
    expect(body.result.isError).toBeFalsy();
    expect(JSON.parse(body.result.content[0]!.text)).toMatchObject({ status: "ok" });
    expect(events.map((e) => e.type)).toEqual(["tool.started", "ui.directive", "tool.finished"]);
    expect(events[1]!.data).toMatchObject({ tool: "ui.show_people" });
    expect(audits).toEqual(["match.find:true"]);
  });
});
