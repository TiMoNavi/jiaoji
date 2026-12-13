/**
 * profile.* 和画像访谈用的 ui.* 工具（契约见 packages/schema/src/mcp/profile.ts、ui.ts）。
 *
 * 网关会把工具抛出的错误统一成“工具调用失败”，模型看不到原因；所以需要让模型知道原因的情况
 * （清单没满足、writes 写不进页面……）一律返回 { ok: false, error } 而不是抛错。
 */
import { conversations } from "@jiaoji/db";
import type { Db } from "@jiaoji/db";
import {
  profileGetContext,
  profileGetDraft,
  profilePropose,
  toJsonSchema,
  toMcpToolName,
  uiAsk,
  uiConfirmFacts,
  uiOpenContactSettings,
  uiSetStage,
  uiShowPreview,
} from "@jiaoji/schema";
import type { ToolDefinition } from "@jiaoji/schema";
import { and, eq, isNull } from "drizzle-orm";
import { AppError } from "../app";
import type { AgentTool, Delegation, ToolContext } from "../mcp/gateway";
import type { ProfileService } from "./service";

function wrap(
  contract: ToolDefinition,
  run: (owner: Delegation, input: unknown, ctx: ToolContext) => Promise<unknown>,
): AgentTool {
  return {
    namespace: contract.namespace,
    auditName: contract.name,
    definition: {
      name: toMcpToolName(contract.name),
      description: contract.description,
      inputSchema: { ...toJsonSchema(contract.input, "input"), type: "object" as const },
    },
    run: async (owner, input, ctx) => {
      if (!ctx) throw new Error("这个工具需要网关提供的运行环境（ctx）");
      return run(owner, input, ctx);
    },
  };
}

export function createProfileTools(db: Db, service: ProfileService): AgentTool[] {
  /** 只有画像对话能用这些工具；对话行里指定了活动的话，镜头跟着活动走 */
  async function guard(owner: Delegation) {
    const [conversation] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, owner.conversationId), eq(conversations.userId, owner.userId), isNull(conversations.deletedAt)));
    if (!conversation || conversation.module !== "profile") throw new AppError("forbidden", "这不是做画像的对话");
    if (conversation.eventId) await service.bindEvent(owner.userId, conversation.eventId);
    return service.conversationReader(owner.conversationId);
  }

  return [
    wrap(profileGetContext, async (owner) => {
      await guard(owner);
      return service.context(owner.userId);
    }),
    wrap(profileGetDraft, async (owner, raw) => {
      await guard(owner);
      return service.digest(owner.userId, profileGetDraft.input.parse(raw).sections);
    }),
    wrap(profilePropose, async (owner, raw, ctx) => {
      const reader = await guard(owner);
      const input = profilePropose.input.parse(raw);
      return service.propose(owner.userId, input, {
        actor: "ai",
        conversationId: owner.conversationId,
        turn: owner.turn,
        userTexts: reader.userTexts,
        latestUserAt: reader.latestUserAt,
        onStage: async (from, to) => {
          await ctx.emitUi({ tool: "ui.set_stage", args: { from, to, auto: true } });
        },
      });
    }),
    wrap(uiAsk, async (owner, raw, ctx) => {
      await guard(owner);
      const input = uiAsk.input.parse(raw);
      try {
        service.validateWrites(input.questions);
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
      const card = await service.addCard(owner.userId, "ask", { questions: input.questions });
      const directive_id = await ctx.emitUi({
        tool: "ui.ask",
        args: {
          card_id: card.id,
          questions: input.questions.map((q) => ({
            question: q.question,
            header: q.header,
            multi: q.multi,
            options: q.options.map(({ writes, ...o }) => ({ ...o, writes_text: writes?.text })),
          })),
        },
      });
      return { directive_id, delivered: true, card: card.id, next: "对方的选择会作为下一条消息发回来；他点的选项已由服务端直接写进页面，不用再 pick" };
    }),
    wrap(uiConfirmFacts, async (owner, raw, ctx) => {
      await guard(owner);
      const input = uiConfirmFacts.input.parse(raw);
      let items;
      try {
        items = await service.factsDigest(owner.userId, input.facts);
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
      const card = await service.addCard(owner.userId, "confirm", { facts: input.facts, prompt: input.prompt });
      const directive_id = await ctx.emitUi({ tool: "ui.confirm_facts", args: { card_id: card.id, prompt: input.prompt, items } });
      return { directive_id, delivered: true, card: card.id, next: "他点“对”由服务端直接确认；点“改一下”或“不要”的结果会作为下一条消息回来" };
    }),
    wrap(uiShowPreview, async (owner, raw, ctx) => {
      await guard(owner);
      const input = uiShowPreview.input.parse(raw);
      let items;
      try {
        items = await service.factsDigest(owner.userId, input.facts);
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
      await service.addCard(owner.userId, "preview", { facts: input.facts, variant: input.variant, caption: input.caption });
      const directive_id = await ctx.emitUi({
        tool: "ui.show_preview",
        args: { variant: input.variant, caption: input.caption, items: items.map(({ fact, block, text }) => ({ fact, block, text })) },
      });
      return { directive_id, delivered: true };
    }),
    wrap(uiSetStage, async (owner, raw, ctx) => {
      await guard(owner);
      const input = uiSetStage.input.parse(raw);
      const result = await service.setStage(owner.userId, input);
      if (!result.ok) return result;
      await ctx.emitUi({ tool: "ui.set_stage", args: { from: result.from, to: result.stage } });
      // 进入看初稿：整页预览和联系方式面板由服务端自动放出
      for (const card of result.cards) {
        if (card.type === "preview") await ctx.emitUi({ tool: "ui.show_preview", args: { variant: "page", caption: "整页初稿", items: [] } });
        if (card.type === "contact") await ctx.emitUi({ tool: "ui.open_contact_settings", args: { reason: String(card.reason ?? "") || undefined } });
      }
      const { cards: _cards, ...rest } = result;
      return rest;
    }),
    wrap(uiOpenContactSettings, async (owner, raw, ctx) => {
      await guard(owner);
      const input = uiOpenContactSettings.input.parse(raw);
      await service.markContactOpened(owner.userId);
      await service.addCard(owner.userId, "contact", { reason: input.reason });
      const directive_id = await ctx.emitUi({ tool: "ui.open_contact_settings", args: input });
      return { directive_id, delivered: true };
    }),
  ];
}
