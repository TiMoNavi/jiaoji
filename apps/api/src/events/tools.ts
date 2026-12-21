/**
 * event.* 工具的实现（对话里起草活动）。契约见 packages/schema/src/mcp/event.ts。
 *
 * 草稿跟着对话走：对话行的 event_id 指向它在写的那场活动，第一次读草稿时自动新建。
 * 事实类字段必须带主办方的原话，并且这句话要能在他自己的消息里找到。
 */
import { conversations, messages } from "@jiaoji/db";
import type { Db } from "@jiaoji/db";
import {
  EventEdit,
  eventGetDraft,
  eventPropose,
  isEventFactField,
  missingForPublish,
  toJsonSchema,
  toMcpToolName,
} from "@jiaoji/schema";
import type { EventDraftField, EventDraftOp, EventDraftView, OwnedEvent } from "@jiaoji/schema";
import { and, desc, eq, isNull } from "drizzle-orm";
import { redactContacts } from "../agent/privacy";
import { AppError } from "../app";
import type { AgentTool, Delegation } from "../mcp/gateway";
import type { EventService } from "./service";

/** 联系方式永远不进页面：原文里的手机号、邮箱，和已经遮蔽成占位符的都拦下 */
const PLACEHOLDER = /\[(?:CONTACT_[A-Z_]+\d*|手机号\d*|邮箱\d*|微信号\d*)\]/;

/** 去掉空白和标点再比较，免得全角半角、标点不同就对不上 */
function squash(text: string) {
  return text.normalize("NFKC").replace(/[\s\p{P}\p{S}]+/gu, "");
}

const CLEARED: Partial<Record<EventDraftField, unknown>> = {
  title: "",
  subtitle: "",
  keywords: [],
  description: "",
  audience: "",
  starts_at: null,
  ends_at: null,
  location: "",
  organizer_name: "",
  capacity: null,
  fee: "",
  highlights: [],
  agenda: [],
  notes: [],
};

function isClear(value: unknown) {
  return value === null || value === "" || (Array.isArray(value) && value.length === 0);
}

function view(event: OwnedEvent, now: Date): EventDraftView {
  return {
    event_id: event.id,
    status: event.status,
    pending_changes: Boolean(event.pending),
    has_poster_background: Boolean(event.settings.poster_id),
    kind: event.kind,
    audience: event.audience,
    join_policy: event.join_policy,
    info: event.info,
    missing: missingForPublish(event.info),
    today: todayText(now),
  };
}

/** 会显示在页面上的文字字段 */
const PUBLIC_COPY = [
  "title",
  "subtitle",
  "keywords",
  "description",
  "highlights",
  "notes",
] as const;
/**
 * “适合谁来”这类话。“面向”偶尔会误伤（面向未来），但实验台里模型常把“面向新能源产业链”写进简介，
 * 误伤的代价只是让模型换个写法重写一次，所以一起拦。
 */
const AUDIENCE_TALK = /适合|面向|欢迎.{0,12}(?:的人|朋友|同学|伙伴|从业者)|受众/;

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

/** 按北京时间给出今天的日期和星期，AI 换算“下周六”这类说法时用 */
function todayText(now: Date) {
  const local = new Date(now.getTime() + 8 * 3_600_000);
  return `${local.toISOString().slice(0, 10)} 周${WEEKDAYS[local.getUTCDay()]}`;
}

export function createEventTools(
  db: Db,
  service: EventService,
  clock = () => new Date(),
): AgentTool[] {
  /** 对话在写的那场活动；没有就新建一份空草稿 */
  async function draftId(owner: Delegation) {
    const [conversation] = await db
      .select()
      .from(conversations)
      .where(
        and(
          eq(conversations.id, owner.conversationId),
          eq(conversations.userId, owner.userId),
          isNull(conversations.deletedAt),
        ),
      );
    if (!conversation || conversation.module !== "event") {
      throw new AppError("forbidden", "这不是办活动的对话");
    }
    if (conversation.eventId) return conversation.eventId;
    const created = await service.create(owner.userId, {});
    const [linked] = await db
      .update(conversations)
      .set({ eventId: created.id })
      .where(and(eq(conversations.id, conversation.id), isNull(conversations.eventId)))
      .returning({ eventId: conversations.eventId });
    if (linked?.eventId) return linked.eventId;
    // 同时来了两次调用，另一次先写进去了
    const [current] = await db
      .select({ eventId: conversations.eventId })
      .from(conversations)
      .where(eq(conversations.id, conversation.id));
    return current!.eventId!;
  }

  /** 这句话是不是主办方自己在这场对话里说过的 */
  async function saidInConversation(conversationId: string, quote: string) {
    const wanted = squash(quote);
    if (wanted.length < 2) return false;
    const rows = await db
      .select({ content: messages.content })
      .from(messages)
      .where(and(eq(messages.conversationId, conversationId), eq(messages.role, "user")))
      .orderBy(desc(messages.seq))
      .limit(100);
    return rows.some((row) => squash(row.content ?? "").includes(wanted));
  }

  async function reject(
    owner: Delegation,
    op: EventDraftOp,
    audience: string,
  ): Promise<string | undefined> {
    const clearing = isClear(op.value);
    if (isEventFactField(op.field) && !clearing) {
      if (op.origin !== "said" || !op.quote) {
        return "这是事实，只能照主办方说的写：先问他，再带上他的原话";
      }
      if (!(await saidInConversation(owner.conversationId, op.quote))) {
        return "在主办方的消息里找不到这句原话，请逐字摘录，或者先问一问他";
      }
    }
    if (clearing && CLEARED[op.field] === undefined) return "这一项不能清空，只能改成别的值";
    const text = JSON.stringify(op.value ?? "");
    if ((PUBLIC_COPY as readonly string[]).includes(op.field)) {
      if (AUDIENCE_TALK.test(text) || (audience.length >= 4 && text.includes(audience))) {
        return "面向人群只写进 audience 字段，公开文字里不要写适合谁、欢迎谁，也不要放面向人群的原话";
      }
    }
    if (PLACEHOLDER.test(text) || redactContacts(text).items.length > 0) {
      return "联系方式不写进活动页面，请换个说法";
    }
    return undefined;
  }

  return [
    {
      namespace: "event",
      auditName: eventGetDraft.name,
      definition: {
        name: toMcpToolName(eventGetDraft.name),
        description: eventGetDraft.description,
        inputSchema: { ...toJsonSchema(eventGetDraft.input, "input"), type: "object" },
      },
      async run(owner) {
        return eventGetDraft.output.parse(
          view(
            await service.chat(owner.userId, await draftId(owner), owner.conversationId),
            clock(),
          ),
        );
      },
    },
    {
      namespace: "event",
      auditName: eventPropose.name,
      definition: {
        name: toMcpToolName(eventPropose.name),
        description: eventPropose.description,
        inputSchema: { ...toJsonSchema(eventPropose.input, "input"), type: "object" },
      },
      async run(owner, raw) {
        const { ops } = eventPropose.input.parse(raw);
        const id = await draftId(owner);
        const rejected: { field: string; reason: string }[] = [];
        const accepted = new Map<EventDraftField, unknown>();

        // 面向人群以这一批里写的为准，没写就用草稿里已有的
        const audience =
          ops.find((op) => op.field === "audience" && typeof op.value === "string")?.value ??
          (await service.chat(owner.userId, id, owner.conversationId)).audience;
        for (const op of ops) {
          const reason = await reject(owner, op, String(audience).trim());
          const value = isClear(op.value) ? (CLEARED[op.field] ?? op.value) : op.value;
          const parsed = reason ? undefined : EventEdit.safeParse({ [op.field]: value });
          if (reason) rejected.push({ field: op.field, reason });
          else if (!parsed?.success) {
            rejected.push({ field: op.field, reason: "格式或长度不对，请对照字段说明改一下" });
          } else accepted.set(op.field, value);
        }

        if (accepted.size > 0) {
          try {
            await service.chat(owner.userId, id, owner.conversationId, {
              propose: EventEdit.parse(Object.fromEntries(accepted)),
            });
          } catch (error) {
            if (!(error instanceof AppError)) throw error;
            for (const field of accepted.keys()) rejected.push({ field, reason: error.message });
            accepted.clear();
          }
        }

        return eventPropose.output.parse({
          applied: [...accepted.keys()],
          rejected,
          draft: view(await service.chat(owner.userId, id, owner.conversationId), clock()),
        });
      },
    },
  ];
}
