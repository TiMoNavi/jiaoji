/**
 * ui.* 工具：只发出前端指令，不改数据（生成式 UI）。见 02 第 5 节、05 第 3 节。
 * 工具调用会变成 SSE `ui.directive` 事件，由工作台壳（14）渲染成卡片。
 * 用户在卡片上的选择作为下一条用户消息回到对话中。
 */
import { z } from "zod";
import { Uuid } from "../common";
import { ProfileStage } from "../flow";
import { SkillChartRef, UiShowSkillsArgs } from "../skill-chart";
import { CompareTable, NeedView, PersonBrief, ShortlistView } from "./match";
import { RedactionKind } from "./material";
import { defineTool } from "./define";
import {
  UiRequestUploadArgs,
  UiAskChoiceArgs,
  UiOpenAssessmentArgs,
  UiOpenContactSettingsArgs,
  UiFocusBlockArgs,
  UiShowPeopleArgs,
  UiComparePeopleArgs,
  UiShowNeedArgs,
  UiShowShortlistArgs,
  UiOpenPersonArgs,
  UiAskArgs,
  UiConfirmFactsArgs,
  UiShowPreviewArgs,
  UiSetStageArgs,
} from "./ui-inputs";

export * from "./ui-inputs";

const DirectiveOutput = z.object({
  directive_id: z.string(),
  delivered: z.boolean(),
});

export const uiAsk = defineTool({
  name: "ui.ask",
  namespace: "ui",
  status: "stable",
  sideEffect: "ui",
  description:
    "在对话里插入选项卡（1–3 个问题，每个 2–4 个选项，推荐项放第一个并标 recommended；“其他”由界面提供）。选项本身就是要写进页面的内容时放进 writes，本人点了由服务端原样写入，不用你再转述；description 只给本人看，不会写进页面。选择会作为下一条消息回来。",
  input: UiAskArgs,
  output: DirectiveOutput.extend({ card: z.string() }),
});
export const uiConfirmFacts = defineTool({
  name: "ui.confirm_facts",
  namespace: "ui",
  status: "stable",
  sideEffect: "ui",
  description:
    "插入“对 / 改一下 / 不要”确认卡，列出 1–6 条草稿，并排显示本人原话和页面上的写法。本人点“对”由服务端直接确认；用来确认你推断的内容，也可以在看初稿时请他核对容易写偏的几条。",
  input: UiConfirmFactsArgs,
  output: DirectiveOutput.extend({ card: z.string() }),
});
export const uiShowPreview = defineTool({
  name: "ui.show_preview",
  namespace: "ui",
  status: "stable",
  sideEffect: "ui",
  description: "在对话里插入一张小预览，展示几条草稿放到页面上的样子；variant 取对应积木的变体。",
  input: UiShowPreviewArgs,
  output: DirectiveOutput,
});
export const uiSetStage = defineTool({
  name: "ui.set_stage",
  namespace: "ui",
  status: "stable",
  sideEffect: "draft",
  description:
    "切换页面顶部显示的阶段（opening / experience / purpose / extras / review）。写进哪类积木，阶段会自动往前推；这个工具主要用来进入看初稿（会检查清单，缺必需项会被拒绝并说明缺什么）和跟着对方回头改。进入 review 时结果里的 thin 是内容还太薄的事实，先接着问、补完再让本人看。发布只能由本人在界面上点，不能切到 publish。",
  input: UiSetStageArgs,
  output: z.object({ stage: ProfileStage }).passthrough(),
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

export const uiShowSkills = defineTool({
  name: "ui.show_skills",
  namespace: "ui",
  status: "stable",
  sideEffect: "ui",
  description:
    "分析能力用 person，与我对照用 pair。传本对话已展示的 person_id 或最近一批简卡从 1 开始的 position。全场能力分布用 event，不传人。图表和原话由服务核对后展示，不给人打分，不猜数字。",
  input: UiShowSkillsArgs,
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
  description: "展示用户在本段对话中标记过感兴趣的人。用户问“我都选了谁”时用。标记不等于发送申请。",
  input: UiShowShortlistArgs,
  output: DirectiveOutput,
});

export const UI_TOOLS = [
  uiRequestUpload,
  uiAskChoice,
  uiAsk,
  uiConfirmFacts,
  uiShowPreview,
  uiSetStage,
  uiOpenAssessment,
  uiOpenContactSettings,
  uiFocusBlock,
  uiShowPeople,
  uiShowSkills,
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
      tool: z.literal("ui.confirm_avatar"),
      args: z.object({
        material_id: Uuid,
        conversation_id: Uuid,
        filename: z.string().max(200),
        description: z.string().max(240).optional(),
        face_count: z.number().int().nonnegative(),
      }),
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
        application: z.literal(true).optional(),
        /** 兼容旧消息。界面只能将其视为打开申请窗的信号，不复用旧理由。 */
        intro_draft: z.object({ draft_id: Uuid, note: z.string().max(300) }).optional(),
      }),
    }),
    z.object({ directive_id: z.string(), tool: z.literal("ui.show_skills"), args: SkillChartRef }),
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
    /** 以下四种由画像服务发出，内容按本人的草稿生成 */
    z.object({
      directive_id: z.string(),
      tool: z.literal("ui.ask"),
      args: z.object({
        card_id: z.string(),
        questions: z.array(
          z.object({
            question: z.string(),
            header: z.string().optional(),
            multi: z.boolean(),
            options: z.array(
              z.object({
                label: z.string(),
                description: z.string().optional(),
                recommended: z.boolean().optional(),
                preview: z
                  .object({ fact: z.string().optional(), text: z.string().optional() })
                  .optional(),
                /** 点了会写进页面的那句话（界面显示“点了会写进页面：……”） */
                writes_text: z.string().optional(),
              }),
            ),
          }),
        ),
      }),
    }),
    z.object({
      directive_id: z.string(),
      tool: z.literal("ui.confirm_facts"),
      args: z.object({
        card_id: z.string(),
        prompt: z.string().optional(),
        items: z.array(
          z.object({
            fact: z.string(),
            block: z.string(),
            text: z.string(),
            quote: z.string().optional(),
          }),
        ),
      }),
    }),
    z.object({
      directive_id: z.string(),
      tool: z.literal("ui.show_preview"),
      args: z.object({
        variant: z.string().optional(),
        caption: z.string().optional(),
        items: z.array(z.object({ fact: z.string(), block: z.string(), text: z.string() })),
      }),
    }),
    z.object({
      directive_id: z.string(),
      tool: z.literal("ui.set_stage"),
      args: z.object({ from: z.string(), to: z.string(), auto: z.boolean().optional() }),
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
