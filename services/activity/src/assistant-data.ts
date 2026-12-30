import {
  ACTIVITY_BLOCKS,
  ActivitySummaryOutput,
  blockDefinition,
  type ActivityKind,
  type ActivityResource,
  type ActivityView,
  type BlockDescription,
  type Person,
  type ToolDefinition,
} from "@jiaoji/schema";
import { z } from "zod";
import { AppError } from "@jiaoji/server";
import { assistantReaders } from "./generated/extensions/assistant";
import { moduleOf } from "./service/states";
import { availableToAssistant } from "./opening";

export type AssistantQuery = {
  views: ActivityView[];
  tool: string;
  input: unknown;
  now: Date;
  personId?: string;
  opened: (id: string | undefined, resource: ActivityResource) => boolean;
  entriesForPerson: (id?: string) => Set<string>;
  fields: () => Map<string, unknown[]>;
  limited: typeof limited;
  people: (list: Person[]) => { id: string; name: string }[];
  matches: (wanted: string | undefined, ...fields: string[]) => boolean;
};

export type AssistantReader = {
  read: (query: AssistantQuery) => Record<string, unknown>;
  /** 只能在查询某人已公开的本场轨迹时，用来核对参与者与作品、队伍的对应关系。 */
  entriesForPerson?: (item: ActivityView, id: string) => string[];
};

const readers: Partial<Record<ActivityKind, AssistantReader>> = assistantReaders;
const limit = 40;

function limited<T>(items: T[], opened: boolean, title: string) {
  if (!opened) return { items: [], note: `这场活动没有开${title}` };
  if (!items.length) return { items, note: "没有符合的内容" };
  return items.length > limit
    ? { items: items.slice(0, limit), note: `一共 ${items.length} 条，只列了前面的` }
    : { items };
}

/** 旧工具按字段汇总。扩展只能交付通过公开摘要契约的数据，不向模型透传配置或整份视图。 */
export function assistantData(items: ActivityView[], tool: string, now: Date, personId?: string) {
  const result = new Map<string, unknown[]>();
  for (const item of items) {
    if (!item.open || !availableToAssistant(item.kind, item.config, now)) continue;
    const description = blockDefinition(item.kind);
    if (!description.ai.some((access) => access.tool === tool)) continue;
    const values = moduleOf(item.kind).assistantData?.(item, tool, now, personId);
    if (!values) continue;
    const selected =
      description.engine === "native" ? values : ActivitySummaryOutput.safeParse(values).data;
    if (!selected) throw new AppError("unavailable", "暂时读不到这项内容，请稍后重试");
    for (const [field, list] of Object.entries(selected)) {
      result.set(field, [...(result.get(field) ?? []), ...list]);
    }
  }
  return result;
}

function canRead(block: BlockDescription) {
  const kind = block.kind as ActivityKind;
  if (block.engine === "native") return !!readers[kind];
  return !!moduleOf(kind).assistantData;
}

export function offered(contract: ToolDefinition) {
  return ACTIVITY_BLOCKS.some(
    (block) => block.ai.some((entry) => entry.tool === contract.name) && canRead(block),
  );
}

type Request = {
  items: ActivityView[];
  sources?: ActivityKind[];
  contract: ToolDefinition;
  input: unknown;
  now: Date;
  organizer: boolean;
};

function readable({ items, sources, contract, now, organizer }: Request) {
  const opened = items.filter(
    (item) =>
      item.open &&
      canRead(blockDefinition(item.kind)) &&
      availableToAssistant(item.kind, item.config, now) &&
      (sources
        ? sources.includes(item.kind)
        : blockDefinition(item.kind).ai[0]?.defaultEnabled === true),
  );
  const allowed = opened.filter(({ kind }) =>
    blockDefinition(kind).ai.some(
      (access) =>
        access.tool === contract.name &&
        (access.audience === "member" || organizer) &&
        (sources !== undefined || access.defaultEnabled === true),
    ),
  );
  return {
    opened: new Map(opened.map((item) => [item.id, blockDefinition(item.kind).provides])),
    allowed,
  };
}

function query(request: Request) {
  const {
    contract: { name: tool },
    input,
    now,
  } = request;
  const personId =
    input && typeof input === "object" && "id" in input && typeof input.id === "string"
      ? input.id
      : undefined;
  const { opened, allowed } = readable(request);
  return (kind: ActivityKind): AssistantQuery => {
    const views = allowed.filter((item) => item.kind === kind);
    return {
      views,
      tool,
      input,
      now,
      personId,
      limited,
      people: (list) => list.map((p) => ({ id: p.user_id, name: p.display_name })),
      matches: (wanted, ...fields) =>
        !wanted || fields.join(" ").toLowerCase().includes(wanted.toLowerCase()),
      opened: (id, resource) => !!id && opened.get(id)?.includes(resource) === true,
      entriesForPerson: (id) => {
        const source = allowed.find((item) => item.id === id);
        return new Set(
          source && personId ? readers[source.kind]?.entriesForPerson?.(source, personId) : [],
        );
      },
      fields: () => assistantData(views, tool, now, personId),
    };
  };
}

function emptyLists(contract: ToolDefinition): Record<string, unknown> {
  const entries =
    contract.output instanceof z.ZodObject ? Object.entries(contract.output.shape) : [];
  return Object.fromEntries(
    entries.filter(([, field]) => field instanceof z.ZodArray).map(([field]) => [field, []]),
  );
}

export function answerActivity(request: Request) {
  const ask = query(request),
    result = emptyLists(request.contract);
  let empty: string | undefined =
    typeof request.input === "object" && request.input && "id" in request.input
      ? "TA 在本场还没有公开的记录"
      : undefined;
  for (const block of ACTIVITY_BLOCKS) {
    if (!block.ai.some((entry) => entry.tool === request.contract.name) || !canRead(block))
      continue;
    const kind = block.kind as ActivityKind;
    const reader = readers[kind],
      input = ask(kind);
    const fields: Record<string, unknown> = reader
      ? reader.read(input)
      : { items: (input.fields().get("items") ?? []).slice(0, limit) };
    if (typeof fields.empty === "string") empty = fields.empty;
    for (const [key, value] of Object.entries(fields)) {
      if (key === "empty") continue;
      const previous = result[key];
      result[key] =
        Array.isArray(value) && Array.isArray(previous) ? [...previous, ...value] : value;
    }
  }
  if (empty && !Object.values(result).some((value) => Array.isArray(value) && value.length))
    result.note = empty;
  return result;
}
