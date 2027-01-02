/**
 * profile.* 和画像访谈用的 ui.* 工具（契约见 packages/schema/src/mcp/profile.ts、ui.ts）。
 *
 * 网关会把工具抛出的错误统一成“工具调用失败”，模型看不到原因；所以需要让模型知道原因的情况
 * （清单没满足、writes 写不进页面……）一律返回 { ok: false, error } 而不是抛错。
 */
import {
  profileGetContext,
  profileGetDraft,
  profilePropose,
  toJsonSchema,
  toMcpToolName,
  ToolConversation,
  Uuid,
  uiAsk,
  uiConfirmFacts,
  uiOpenContactSettings,
  uiSetStage,
  uiShowPreview,
} from "@jiaoji/schema";
import type { ToolDefinition } from "@jiaoji/schema";

import { AppError } from "@jiaoji/server";
import { type AgentTool, type Delegation, type ToolContext } from "@jiaoji/server";
import type { ProfileService } from "./service";

type Json = Record<string, unknown>;

/**
 * 模型看工具参数靠 JSON Schema。契约导出时，登记过 id 的类型会写成 `$ref` 指向 `$defs`，
 * 经 LibreChat 转给模型后，顶层只剩一个引用，模型看不到参数长什么样，干脆不调用（试跑里 profile_propose 一次都没被调用）。
 * 所以给模型的版本把引用都展开，不留 `$defs`。契约里没有递归类型，展开有深度上限兜底。
 */
export function inlineRefs(schema: Json): Json {
  const defs = (schema.$defs ?? {}) as Record<string, Json>;
  const walk = (node: unknown, depth: number): unknown => {
    if (depth > 24) return {};
    if (Array.isArray(node)) return node.map((item) => walk(item, depth + 1));
    if (!node || typeof node !== "object") return node;
    const object = node as Json;
    if (typeof object.$ref === "string") {
      const target = defs[object.$ref.replace("#/$defs/", "")];
      const { $ref: _ref, ...rest } = object;
      return target ? walk({ ...target, ...rest }, depth + 1) : rest;
    }
    return Object.fromEntries(
      Object.entries(object)
        .filter(([key]) => key !== "$defs" && key !== "$schema")
        .map(([key, value]) => [key, walk(value, depth + 1)]),
    );
  };
  return walk(schema, 0) as Json;
}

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
      inputSchema: {
        ...inlineRefs(toJsonSchema(contract.input, "input") as Json),
        type: "object" as const,
      },
    },
    run: async (owner, input, ctx) => {
      if (!ctx) throw new Error("这个工具需要网关提供的运行环境（ctx）");
      return run(owner, input, ctx);
    },
  };
}

function profileGuard(service: ProfileService) {
  // 只认对话服务随本次委派传来的访谈，工具参数不能提供或覆盖这个上下文。
  return async (owner: Delegation, evidence: "none" | "count" | "history" = "none") => {
    const conversation = ToolConversation.safeParse(owner.conversation).data;
    if (
      !Uuid.safeParse(owner.conversationId).success ||
      owner.eventId !== undefined ||
      conversation?.module !== "profile" ||
      (conversation.eventId === null) !== (conversation.admissionId === null) ||
      (evidence === "none" && conversation.userTextCount !== 0) ||
      (evidence === "history"
        ? conversation.userTexts.length !== conversation.userTextCount
        : conversation.userTexts.length !== 0 || conversation.latestUserAt !== null)
    )
      throw new AppError("forbidden", "这不是做画像的对话");
    const selected = await service.forEvent(
      owner.userId,
      conversation.eventId ?? undefined,
      conversation.admissionId ?? undefined,
    );
    return { service: selected, conversation };
  };
}
type ProfileGuard = ReturnType<typeof profileGuard>;

function draftTools(guard: ProfileGuard) {
  return [
    wrap(profileGetContext, async (owner) => {
      const { service } = await guard(owner);
      return service.context(owner.userId);
    }),
    wrap(profileGetDraft, async (owner, raw) => {
      const { service } = await guard(owner);
      return service.digest(owner.userId, profileGetDraft.input.parse(raw).sections);
    }),
    wrap(profilePropose, async (owner, raw, ctx) => {
      const { service, conversation } = await guard(owner, "history");
      const input = profilePropose.input.parse(raw);
      return service.propose(owner.userId, input, {
        actor: "ai",
        conversationId: owner.conversationId,
        turn: owner.turn,
        userTexts: conversation.userTexts,
        latestUserAt: conversation.latestUserAt ? new Date(conversation.latestUserAt) : null,
        onStage: async (from, to) => {
          await ctx.emitUi({ tool: "ui.set_stage", args: { from, to, auto: true } });
        },
      });
    }),
  ];
}

function questionTool(guard: ProfileGuard) {
  return [
    wrap(uiAsk, async (owner, raw, ctx) => {
      const { service, conversation } = await guard(owner, "count");
      const input = uiAsk.input.parse(raw);
      try {
        service.validateWrites(input.questions);
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
      const review = {
        conversationId: owner.conversationId,
        previousMessages: conversation.userTextCount,
      };
      const card = await service.addCard(owner.userId, "ask", {
        questions: input.questions,
        review,
      });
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
      return {
        directive_id,
        delivered: true,
        card: card.id,
        next: "对方的选择会作为下一条消息发回来；他点的选项已由服务端直接写进页面，不用再 pick",
      };
    }),
  ];
}

function confirmationTool(guard: ProfileGuard) {
  return [
    wrap(uiConfirmFacts, async (owner, raw, ctx) => {
      const { service, conversation } = await guard(owner, "count");
      const input = uiConfirmFacts.input.parse(raw);
      let items;
      try {
        items = await service.factsDigest(owner.userId, input.facts);
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
      const card = await service.addCard(owner.userId, "confirm", {
        facts: input.facts,
        prompt: input.prompt,
        review: {
          conversationId: owner.conversationId,
          previousMessages: conversation.userTextCount,
          revisions: Object.fromEntries(items.map((item) => [item.fact, item.revision])),
        },
      });
      const directive_id = await ctx.emitUi({
        tool: "ui.confirm_facts",
        args: {
          card_id: card.id,
          prompt: input.prompt,
          items: items.map(({ revision: _revision, ...item }) => item),
        },
      });
      return {
        directive_id,
        delivered: true,
        card: card.id,
        next: "他点“对”由服务端直接确认；点“改一下”或“不要”的结果会作为下一条消息回来",
      };
    }),
  ];
}

function previewTool(guard: ProfileGuard) {
  return [
    wrap(uiShowPreview, async (owner, raw, ctx) => {
      const { service } = await guard(owner);
      const input = uiShowPreview.input.parse(raw);
      let items;
      try {
        items = await service.factsDigest(owner.userId, input.facts);
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
      await service.addCard(owner.userId, "preview", {
        facts: input.facts,
        variant: input.variant,
        caption: input.caption,
      });
      const directive_id = await ctx.emitUi({
        tool: "ui.show_preview",
        args: {
          variant: input.variant,
          caption: input.caption,
          items: items.map(({ fact, block, text }) => ({ fact, block, text })),
        },
      });
      return { directive_id, delivered: true };
    }),
  ];
}

function stageTools(guard: ProfileGuard) {
  return [
    wrap(uiSetStage, async (owner, raw, ctx) => {
      const { service } = await guard(owner);
      const input = uiSetStage.input.parse(raw);
      const result = await service.setStage(owner.userId, input);
      if (!result.ok) return result;
      await ctx.emitUi({ tool: "ui.set_stage", args: { from: result.from, to: result.stage } });
      // 进入看初稿：整页预览和联系方式面板由服务端自动放出
      for (const card of result.cards) {
        if (card.type === "preview")
          await ctx.emitUi({
            tool: "ui.show_preview",
            args: { variant: "page", caption: "整页初稿", items: [] },
          });
        if (card.type === "contact")
          await ctx.emitUi({
            tool: "ui.open_contact_settings",
            args: { reason: String(card.reason ?? "") || undefined },
          });
      }
      const { cards: _cards, ...rest } = result;
      return rest;
    }),
    wrap(uiOpenContactSettings, async (owner, raw, ctx) => {
      const { service } = await guard(owner);
      const input = uiOpenContactSettings.input.parse(raw);
      await service.markContactOpened(owner.userId);
      await service.addCard(owner.userId, "contact", { reason: input.reason });
      const directive_id = await ctx.emitUi({ tool: "ui.open_contact_settings", args: input });
      return { directive_id, delivered: true };
    }),
  ];
}

export function createProfileTools(service: ProfileService): AgentTool[] {
  const guard = profileGuard(service);
  return [
    ...draftTools(guard),
    ...questionTool(guard),
    ...confirmationTool(guard),
    ...previewTool(guard),
    ...stageTools(guard),
  ];
}
