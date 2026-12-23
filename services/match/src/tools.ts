/**
 * match.* 与需要读数据的 ui.* 工具（任务 41）：接到 MCP 网关。
 *
 * 做法：参数一律用契约校验；卡片由服务端生成并经 `ctx.emitUi` 推进对话，Agent 只传 id；
 * 业务上的“找不到、没权限”作为正常结果返回给 Agent（带 error），其他错误由网关统一处理（不泄露细节）。
 */
import {
  type PersonBrief,
  MatchAskAboutArgs,
  MatchBrowseArgs,
  MatchCompareArgs,
  MatchFeedbackArgs,
  MatchFindArgs,
  matchEventInfo,
  MatchGetPersonArgs,
  MatchIntroduceArgs,
  UiComparePeopleArgs,
  UiOpenPersonArgs,
  UiShowNeedArgs,
  UiShowPeopleArgs,
  UiShowShortlistArgs,
  matchAskAbout,
  matchBrowse,
  matchCompare,
  matchFeedback,
  matchFind,
  matchGetPerson,
  matchIntroduce,
  uiComparePeople,
  uiOpenPerson,
  uiShowNeed,
  uiShowPeople,
  uiShowShortlist,
} from "@jiaoji/schema";
import type { InternalApi, MATCH_INTERNAL } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { agentTool } from "@jiaoji/server";
import { type AgentTool } from "@jiaoji/server";
import { MatchError } from "./service";
import type { MatchService } from "./service";

async function guarded<T>(work: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof MatchError) return { error: error.message };
    throw error;
  }
}

// 发布页仅由 UI 渲染，其中可能有读者可见但未授权 AI 引用的内容。
function forAgent({ page: _page, ...brief }: PersonBrief) {
  return brief;
}

/** 提供方：跑一个工具，把要推给前端的指令攒起来随结果带回 */
export function createMatchApi(service: MatchService): InternalApi<typeof MATCH_INTERNAL> {
  const tools = createMatchTools(service);
  return {
    async tool({ owner, name, input }) {
      const tool = tools.find((candidate) => candidate.definition.name === name);
      if (!tool) throw new AppError("not_found", "没有这个工具");
      const directives: unknown[] = [];
      const output = await tool.run(owner, input, {
        emitUi: async (directive) => `pending-${directives.push(directive)}`,
      });
      return { output, directives };
    },
  };
}

/** 调用方（持有对话的进程）：工具定义照旧，执行交给推荐服务，指令在这里推进对话 */
export function remoteMatchTools(
  api: Pick<InternalApi<typeof MATCH_INTERNAL>, "tool">,
): AgentTool[] {
  // 只取定义；实现里用到的 service 不会在本进程执行
  return createMatchTools({} as MatchService).map((tool) => ({
    ...tool,
    run: async (owner, input, ctx) => {
      if (!ctx) throw new Error("这个工具需要网关提供的运行环境（ctx）");
      const name = tool.definition.name;
      const { output, directives } = await api.tool({ owner, name, input });
      let directiveId: string | undefined;
      for (const directive of directives) {
        directiveId = await ctx.emitUi(directive as Parameters<typeof ctx.emitUi>[0]);
      }
      return directiveId && output && typeof output === "object" && "directive_id" in output
        ? { ...output, directive_id: directiveId }
        : output;
    },
  }));
}

export function createMatchTools(service: MatchService): AgentTool[] {
  return [
    agentTool(matchEventInfo, (owner) => guarded(() => service.eventInfo(owner))),
    agentTool(matchFind, (owner, input, ctx) =>
      guarded(async () => {
        const args = MatchFindArgs.parse(input);
        const result = await service.find(owner, args);
        // 卡片由服务端直接推到对话里，Agent 不能改内容，也不用重复
        if (result.people.length > 0) {
          await ctx.emitUi({
            tool: "ui.show_people",
            args: { run_id: result.run_id, people: result.people },
          });
        }
        return { ...result, people: result.people.map(forAgent) };
      }),
    ),
    agentTool(matchBrowse, (owner, input) =>
      guarded(async () => {
        const result = await service.browse(owner, MatchBrowseArgs.parse(input));
        return { ...result, people: result.people.map(forAgent) };
      }),
    ),
    agentTool(matchGetPerson, (owner, input) =>
      guarded(async () => {
        const { brief, facts, coverage } = await service.getPerson(
          owner,
          MatchGetPersonArgs.parse(input).id,
        );
        return { brief: forAgent(brief), facts, coverage };
      }),
    ),
    agentTool(matchAskAbout, (owner, input) =>
      guarded(() => {
        const args = MatchAskAboutArgs.parse(input);
        return service.askAbout(owner, args.ids, args.question);
      }),
    ),
    agentTool(matchCompare, (owner, input) =>
      guarded(() => {
        const args = MatchCompareArgs.parse(input);
        return service.compare(owner, args.ids, args.focus);
      }),
    ),
    agentTool(matchFeedback, (owner, input) =>
      guarded(() => service.feedback(owner, MatchFeedbackArgs.parse(input))),
    ),
    agentTool(matchIntroduce, (owner, input, ctx) =>
      guarded(async () => {
        const args = MatchIntroduceArgs.parse(input);
        const { draft, brief } = await service.introduce(owner, args);
        await ctx.emitUi({
          tool: "ui.open_person",
          args: { person: brief, intro_draft: { draft_id: draft.id, note: draft.note } },
        });
        return { draft_id: draft.id, note: draft.note, status: "draft" as const };
      }),
    ),
    agentTool(uiShowPeople, (owner, input, ctx) =>
      guarded(async () => {
        const args = UiShowPeopleArgs.parse(input);
        const people = await service.cards(owner, args.ids);
        const directive_id = await ctx.emitUi({
          tool: "ui.show_people",
          args: { ...(args.title ? { title: args.title } : {}), people: people.slice(0, 6) },
        });
        return { directive_id, delivered: true };
      }),
    ),
    agentTool(uiOpenPerson, (owner, input, ctx) =>
      guarded(async () => {
        const args = UiOpenPersonArgs.parse(input);
        const [person] = await service.cards(owner, [args.id]);
        const directive_id = await ctx.emitUi({
          tool: "ui.open_person",
          args: { person: person!, ...(args.focus ? { focus: args.focus } : {}) },
        });
        return { directive_id, delivered: true };
      }),
    ),
    agentTool(uiComparePeople, (owner, input, ctx) =>
      guarded(async () => {
        const args = UiComparePeopleArgs.parse(input);
        const table = await service.compareTable(owner, args.ids, args.focus);
        const directive_id = await ctx.emitUi({ tool: "ui.compare_people", args: table });
        return { directive_id, delivered: true };
      }),
    ),
    agentTool(uiShowNeed, (owner, input, ctx) =>
      guarded(async () => {
        const args = UiShowNeedArgs.parse(input);
        const view = await service.need(owner, args.run_id);
        const directive_id = await ctx.emitUi({ tool: "ui.show_need", args: view });
        return { directive_id, delivered: true };
      }),
    ),
    agentTool(uiShowShortlist, (owner, input, ctx) =>
      guarded(async () => {
        UiShowShortlistArgs.parse(input);
        const view = await service.shortlist(owner);
        const directive_id = await ctx.emitUi({ tool: "ui.show_shortlist", args: view });
        return { directive_id, delivered: true };
      }),
    ),
  ];
}
