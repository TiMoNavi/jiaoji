/** UI 指令工具接收的参数。展示给用户的结果结构见 ui.ts。 */
import { z } from "zod";
import { Uuid } from "../common";
import { BlockId, FactId } from "../ids";
import { ProfileStage } from "../flow";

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

/* ------------------------------ 画像访谈的交互卡片 ------------------------------ */

/** 点了这个选项就原样写进页面的一条（点选后由服务端写入，AI 不再转述） */
export const UiAskWrites = z.object({
  block: z.string().min(1).max(40),
  value: z.record(z.string(), z.unknown()),
  text: z.string().min(1).max(500),
});
export const UiAskOption = z.object({
  label: z.string().min(1).max(40),
  description: z.string().max(120).optional(),
  recommended: z.boolean().optional(),
  preview: z.object({ fact: FactId.optional(), text: z.string().max(300).optional() }).optional(),
  writes: UiAskWrites.optional(),
});
export const UiAskArgs = z.object({
  questions: z
    .array(
      z.object({
        question: z.string().min(1).max(200),
        header: z.string().max(8).optional(),
        multi: z.boolean().default(false),
        /** 2–4 个选项；“其他”由前端固定提供 */
        options: z.array(UiAskOption).min(2).max(4),
      }),
    )
    .min(1)
    .max(3),
});
export const UiConfirmFactsArgs = z.object({
  facts: z.array(FactId).min(1).max(6),
  prompt: z.string().max(120).optional(),
});
export const UiShowPreviewArgs = z.object({
  facts: z.array(FactId).min(1).max(8),
  variant: z.string().max(30).optional(),
  caption: z.string().max(60).optional(),
});
export const UiSetStageArgs = z.object({
  stage: ProfileStage,
  /** 对方明确说要先看稿时放行（清单没满足也进入看初稿） */
  user_asked: z.boolean().optional(),
});
