/**
 * ui.* 工具：只发出前端指令，不改数据（生成式 UI）。见 02 第 5 节、05 第 3 节。
 * 工具调用会变成 SSE `ui.directive` 事件，由工作台壳（14）渲染成卡片。
 * 用户在卡片上的选择作为下一条用户消息回到对话中。
 */
import { z } from "zod";
import { Uuid } from "../common";
import { BlockId } from "../ids";
import { CompareTable, NeedView, PersonBrief, ShortlistView } from "./match";
import { RedactionKind } from "./material";
import { defineTool } from "./define";

const DirectiveOutput = z.object({
  directive_id: z.string(),
  delivered: z.boolean(),
});

export const UploadKind = z.enum(["file", "link", "photo"]);

export const UiRequestUploadArgs = z.object({
  kinds: z.array(UploadKind).min(1).max(3),
  hint: z.string().max(120).optional(),
});
export const UiAskChoiceArgs = z.object({
  question: z.string().min(1).max(200),
  options: z
    .array(
      z.object({
        id: z.string().max(40).optional(),
        label: z.string().min(1).max(40),
        description: z.string().max(120).optional(),
      }),
    )
    .min(2)
    .max(8),
  multi: z.boolean().default(false),
  /** 允许“其他”自由输入 */
  allow_other: z.boolean().default(true),
});
export const AssessmentInstrument = z.enum([
  "card_sort",
  "mini_ipip",
  "gallup_self_report",
  "mbti_self_report",
]);
export const UiOpenAssessmentArgs = z.object({ instrument: AssessmentInstrument.optional() });
export const UiOpenContactSettingsArgs = z.object({ reason: z.string().max(120).optional() });
export const UiFocusBlockArgs = z.object({ block_id: BlockId });
/** 模型只传 id：卡片内容由服务端按读者的权限生成，模型改不了 */
export const UiShowPeopleArgs = z.object({
  ids: z.array(Uuid).min(1).max(6),
  title: z.string().max(40).optional(),
});
export const UiComparePeopleArgs = z.object({
  ids: z.array(Uuid).min(2).max(4),
  /** 用户最关心的角度，没有就按这次找人的判断标准比 */
  focus: z.string().max(100).optional(),
});
export const UiShowNeedArgs = z.object({
  /** 没有就用最近一次找人 */
  run_id: Uuid.optional(),
});
export const UiShowShortlistArgs = z.object({});
export const UiOpenPersonArgs = z.object({
  id: Uuid,
  /** 打开后高亮的那条事实 */
  focus: z.string().max(40).optional(),
});

export const uiRequestUpload = defineTool({
  name: "ui.request_upload",
  namespace: "ui",
  status: "stable",
  sideEffect: "ui",
  description: "在对话中插入上传卡片（文件、链接、照片）。",
  input: UiRequestUploadArgs,
  output: DirectiveOutput,
});

export const uiAskChoice = defineTool({
  name: "ui.ask_choice",
  namespace: "ui",
  status: "stable",
  sideEffect: "ui",
  description: "插入选项按钮，减少打字（例如组队状态）。用户的选择会作为下一条消息返回。",
  input: UiAskChoiceArgs,
  output: DirectiveOutput,
});

export const uiOpenAssessment = defineTool({
  name: "ui.open_assessment",
  namespace: "ui",
  status: "stable",
  sideEffect: "ui",
  description: "打开测评卡片（优势卡片排序、Mini-IPIP、盖洛普或 MBTI 自填）。",
  input: UiOpenAssessmentArgs,
  output: DirectiveOutput,
});

export const uiOpenContactSettings = defineTool({
  name: "ui.open_contact_settings",
  namespace: "ui",
  status: "stable",
  sideEffect: "ui",
  description: "打开联系方式面板。联系方式不在对话里处理，一律引导用户到这里设置。",
  input: UiOpenContactSettingsArgs,
  output: DirectiveOutput,
});

export const uiFocusBlock = defineTool({
  name: "ui.focus_block",
  namespace: "ui",
  status: "stable",
  sideEffect: "ui",
  description: "画布滚动到某个积木并高亮。",
  input: UiFocusBlockArgs,
  output: DirectiveOutput,
});

export const uiShowPeople = defineTool({
  name: "ui.show_people",
  namespace: "ui",
  status: "stable",
  sideEffect: "ui",
  description:
    "在对话里插入一组人物简卡（最多 6 张），用于展示 match.browse 的结果或回顾之前出现过的人。id 必须是本次对话里出现过的人或本场成员；卡片内容由服务端生成。match.find 的结果已经自动展示，不要重复调用。",
  input: UiShowPeopleArgs,
  output: DirectiveOutput,
});

export const uiOpenPerson = defineTool({
  name: "ui.open_person",
  namespace: "ui",
  status: "stable",
  sideEffect: "ui",
  description:
    "在对话中间打开某个人的详情（TA 自己写的资料、逐条对照），用户不用离开对话。用户说“看看第 2 位的详情”时调用。",
  input: UiOpenPersonArgs,
  output: DirectiveOutput,
});

export const uiComparePeople = defineTool({
  name: "ui.compare_people",
  namespace: "ui",
  status: "stable",
  sideEffect: "ui",
  description:
    "在对话里插入并排对比表（2–4 位，按这次找人的判断标准逐条对照，附原文）。用户想比较几位时用；表由服务端生成。需要文字建议时再调用 match.compare。",
  input: UiComparePeopleArgs,
  output: DirectiveOutput,
});

export const uiShowNeed = defineTool({
  name: "ui.show_need",
  namespace: "ui",
  status: "stable",
  sideEffect: "ui",
  description:
    "展示“我理解的需求”：这次找人用的目标、角度和判断标准。用户觉得方向不对或想调整条件时用；用户可以在卡片上改条件，提交后会作为下一条消息回来，你再调用 match.find 重新找。",
  input: UiShowNeedArgs,
  output: DirectiveOutput,
});

export const uiShowShortlist = defineTool({
  name: "ui.show_shortlist",
  namespace: "ui",
  status: "stable",
  sideEffect: "ui",
  description: "展示用户标记过“想认识”的人和起草过的介绍草稿（候选夹）。用户问“我都选了谁”时用。",
  input: UiShowShortlistArgs,
  output: DirectiveOutput,
});

export const UI_TOOLS = [
  uiRequestUpload,
  uiAskChoice,
  uiOpenAssessment,
  uiOpenContactSettings,
  uiFocusBlock,
  uiShowPeople,
  uiOpenPerson,
  uiComparePeople,
  uiShowNeed,
  uiShowShortlist,
] as const;

/**
 * SSE `ui.directive` 的内容。除了 ui.* 工具产生的指令，还有服务端自己发出的：
 * - `ui.save_contact_prompt`：用户消息里识别出联系方式，已替换成占位符，询问是否保存（10 / 02 第 6 节）。
 *   这里只带占位符和种类，**不带原值**；原值由联系方式服务通过单独的接口取回。
 */
export const UiDirective = z
  .discriminatedUnion("tool", [
    z.object({
      directive_id: z.string(),
      tool: z.literal("ui.request_upload"),
      args: UiRequestUploadArgs,
    }),
    z.object({ directive_id: z.string(), tool: z.literal("ui.ask_choice"), args: UiAskChoiceArgs }),
    z.object({
      directive_id: z.string(),
      tool: z.literal("ui.open_assessment"),
      args: UiOpenAssessmentArgs,
    }),
    z.object({
      directive_id: z.string(),
      tool: z.literal("ui.open_contact_settings"),
      args: UiOpenContactSettingsArgs,
    }),
    z.object({
      directive_id: z.string(),
      tool: z.literal("ui.focus_block"),
      args: UiFocusBlockArgs,
    }),
    z.object({
      directive_id: z.string(),
      tool: z.literal("ui.show_people"),
      args: z.object({
        title: z.string().max(40).optional(),
        /** 这批卡来自哪次找人；浏览或回顾时没有 */
        run_id: Uuid.optional(),
        people: z.array(PersonBrief).min(1).max(6),
      }),
    }),
    z.object({
      directive_id: z.string(),
      tool: z.literal("ui.open_person"),
      args: z.object({
        person: PersonBrief,
        focus: z.string().max(40).optional(),
        /** 正在起草的介绍；用户在详情里点“发送介绍请求”才会发出（任务 24） */
        intro_draft: z.object({ draft_id: Uuid, note: z.string().max(300) }).optional(),
      }),
    }),
    z.object({
      directive_id: z.string(),
      tool: z.literal("ui.compare_people"),
      args: CompareTable,
    }),
    z.object({
      directive_id: z.string(),
      tool: z.literal("ui.show_need"),
      args: NeedView,
    }),
    z.object({
      directive_id: z.string(),
      tool: z.literal("ui.show_shortlist"),
      args: ShortlistView,
    }),
    z.object({
      directive_id: z.string(),
      tool: z.literal("ui.save_contact_prompt"),
      args: z.object({
        items: z.array(z.object({ placeholder: z.string(), kind: RedactionKind })).min(1),
      }),
    }),
    z.object({
      directive_id: z.string(),
      tool: z.literal("profile.polish"),
      args: z.object({
        targets: z.array(
          z.object({ fact: z.string(), path: z.string().optional(), options: z.array(z.string()) }),
        ),
      }),
    }),
  ])
  .meta({ id: "UiDirective" });
export type UiDirective = z.infer<typeof UiDirective>;
