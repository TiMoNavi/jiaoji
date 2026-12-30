/**
 * event.* 工具的实现（对话里起草活动）。契约见 packages/schema/src/mcp/event.ts。
 *
 * 对话服务负责新建和绑定，工具只接受本轮已核实的活动与本人原话。
 * 事实类字段必须带主办方的原话，并且这句话要能在他自己的消息里找到。
 */

import {
  EventEdit,
  ToolConversation,
  Uuid,
  eventGetDraft,
  eventPropose,
  isEventFactField,
  missingForPublish,
  toJsonSchema,
  toMcpToolName,
} from "@jiaoji/schema";
import type { EventDraftField, EventDraftOp, EventDraftView, OwnedEvent } from "@jiaoji/schema";

import { AppError, redactContacts, redactionLabels } from "@jiaoji/server";
import { type AgentTool, type Delegation } from "@jiaoji/server";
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

function hideContacts(text: string) {
  const masked = redactContacts(text);
  // 短标签不会让已接近长度上限的关键词等字段超长，也能拦住模型把标签写回页面。
  return masked.items.reduce(
    (value, { kind, placeholder }) => value.replaceAll(placeholder, `[${redactionLabels[kind]}]`),
    masked.text,
  );
}

function toolInfo(info: OwnedEvent["info"]): EventDraftView["info"] {
  return {
    title: hideContacts(info.title),
    subtitle: hideContacts(info.subtitle),
    keywords: info.keywords.map(hideContacts),
    description: hideContacts(info.description),
    starts_at: info.starts_at,
    ends_at: info.ends_at,
    location: hideContacts(info.location),
    organizer_name: hideContacts(info.organizer_name),
    capacity: info.capacity,
    fee: hideContacts(info.fee),
    highlights: info.highlights.map(({ title, text }) => ({
      title: hideContacts(title),
      text: hideContacts(text),
    })),
    agenda: info.agenda.map(({ time, title }) => ({
      time: hideContacts(time),
      title: hideContacts(title),
    })),
    notes: info.notes.map(hideContacts),
  };
}

function view(event: OwnedEvent, now: Date): EventDraftView {
  return {
    event_id: event.id,
    status: event.status,
    pending_changes: Boolean(event.pending),
    has_poster_background: Boolean(event.settings.poster_id),
    kind: event.kind,
    audience: hideContacts(event.audience),
    join_policy: event.join_policy,
    info: toolInfo(event.info),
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

type Drafting = { service: EventService; clock: () => Date };

// 绑定取自对话进程的本轮确认，模型的 input 不能提供或补写任何授权字段。
function contextFor(owner: Delegation, allowTexts: boolean) {
  const parsed = ToolConversation.safeParse(owner.conversation);
  const context = parsed.success ? parsed.data : null;
  if (
    !context ||
    !Uuid.safeParse(owner.conversationId).success ||
    owner.eventId !== undefined ||
    context.module !== "event" ||
    !context.eventId ||
    context.admissionId !== null ||
    context.latestUserAt !== null ||
    context.userTextCount !== context.userTexts.length ||
    context.userTexts.length > (allowTexts ? 100 : 0)
  )
    throw new AppError("forbidden", "这不是办活动的对话");
  return { id: context.eventId, texts: context.userTexts };
}

function saidInConversation(texts: string[], quote: string) {
  const wanted = squash(quote);
  return wanted.length >= 2 && texts.some((text) => squash(text).includes(wanted));
}
function reject(texts: string[], op: EventDraftOp, audience: string): string | undefined {
  // 对话中的联系方式已经遮蔽，先检查写入值，避免把拒绝原因误报成找不到原话。
  // 先逐个检查字符串，避免 JSON 转义换行和制表后认不出渠道后面的账号。
  const text = JSON.stringify(op.value ?? "", (_key, value: unknown) =>
    typeof value === "string" ? redactContacts(value).text : value,
  );
  if (PLACEHOLDER.test(text) || redactContacts(text).items.length > 0) {
    return "联系方式不写进活动页面，请换个说法";
  }
  const clearing = isClear(op.value);
  if (isEventFactField(op.field) && !clearing) {
    if (op.origin !== "said" || !op.quote) {
      return "这是事实，只能照主办方说的写：先问他，再带上他的原话";
    }
    if (!saidInConversation(texts, op.quote)) {
      return "在主办方的消息里找不到这句原话，请逐字摘录，或者先问一问他";
    }
  }
  if (clearing && CLEARED[op.field] === undefined) return "这一项不能清空，只能改成别的值";
  if ((PUBLIC_COPY as readonly string[]).includes(op.field)) {
    if (AUDIENCE_TALK.test(text) || (audience.length >= 4 && text.includes(audience))) {
      return "面向人群只写进 audience 字段，公开文字里不要写适合谁、欢迎谁，也不要放面向人群的原话";
    }
  }
  return undefined;
}
function getDraftTool({ service, clock }: Drafting): AgentTool {
  return {
    namespace: "event",
    auditName: eventGetDraft.name,
    definition: {
      name: toMcpToolName(eventGetDraft.name),
      description: eventGetDraft.description,
      inputSchema: { ...toJsonSchema(eventGetDraft.input, "input"), type: "object" },
    },
    async run(owner) {
      const { id } = contextFor(owner, false);
      return eventGetDraft.output.parse(
        view(await service.chat(owner.userId, id, owner.conversationId), clock()),
      );
    },
  };
}
async function parseEdits(
  context: Drafting,
  owner: Delegation,
  { id, texts }: ReturnType<typeof contextFor>,
  ops: EventDraftOp[],
) {
  const { service } = context;
  const rejected: { field: string; reason: string }[] = [];
  const accepted = new Map<EventDraftField, unknown>();

  // 面向人群以这一批里写的为准，没写就用草稿里已有的
  const audience =
    ops.find((op) => op.field === "audience" && typeof op.value === "string")?.value ??
    (await service.chat(owner.userId, id, owner.conversationId)).audience;
  for (const op of ops) {
    const reason = reject(texts, op, String(audience).trim());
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
  return { accepted, rejected };
}
function editDraftTool(context: Drafting): AgentTool {
  const { service, clock } = context;
  return {
    namespace: "event",
    auditName: eventPropose.name,
    definition: {
      name: toMcpToolName(eventPropose.name),
      description: eventPropose.description,
      inputSchema: { ...toJsonSchema(eventPropose.input, "input"), type: "object" },
    },
    async run(owner, raw) {
      const { ops } = eventPropose.input.parse(raw);
      const source = contextFor(owner, true);
      const { id } = source;
      const { accepted, rejected } = await parseEdits(context, owner, source, ops);
      return eventPropose.output.parse({
        applied: [...accepted.keys()],
        rejected,
        draft: view(await service.chat(owner.userId, id, owner.conversationId), clock()),
      });
    },
  };
}
export function createEventTools(service: EventService, clock = () => new Date()): AgentTool[] {
  const context = { service, clock };
  return [getDraftTool(context), editDraftTool(context)];
}
