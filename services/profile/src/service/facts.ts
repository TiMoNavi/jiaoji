import { OpError, type Draft } from "./types";
import { containsContact, metaOf, type FactMeta, type FactRow, type Origin } from "../model";
import type { ProfileRuntime } from "./runtime";
import { getBlock, listBlocks, newFactId } from "@jiaoji/schema";
import { issuesText } from "./validation";

export function touch(draft: Draft, row: FactRow, now: Date) {
  if (!row.rev && row.eventId && draft.selection?.admissionId) {
    meta(row, { admissionId: draft.selection.admissionId });
  }
  row.rev += 1;
  row.updatedAt = now;
  draft.rows.set(row.id, row);
  draft.changed.set(row.id, row);
}

export function meta(row: FactRow, patch: Partial<FactMeta>) {
  row.sourceRef = { ...metaOf(row), ...patch };
}

/** 写入后的确认状态：本人原话核对得上、或本人点选的，直接生效；其余等本人确认 */
export function settle(
  runtime: ProfileRuntime,
  row: FactRow,
  origin: Origin,
  verbatim: boolean,
  promise: boolean,
): string | null {
  const { clock } = runtime;

  if ((origin === "said" || origin === "material") && !verbatim) {
    meta(row, { origin: "inferred", quote: undefined, confirmedAt: undefined });
    row.status = "draft";
    return origin === "said"
      ? "quote 在对方的消息里找不到原文，已按 inferred 处理，需要他确认"
      : "quote 在这份资料里找不到原文，已按 inferred 处理，需要他确认";
  }
  if (origin !== "picked" && origin !== "user" && promise) {
    meta(row, { origin });
    row.status = "draft";
    return "“能给”的内容要本人点选或确认后才上页面：用 ui.confirm_facts 请他看一眼，或者下次放进 ui.ask 的 writes";
  }
  meta(row, { origin });
  row.status = origin === "inferred" ? "draft" : "confirmed";
  if (row.status === "confirmed") meta(row, { confirmedAt: clock().toISOString() });
  return null;
}

export function validateItem(block: string, value: unknown, text?: string) {
  const definition = getBlock(block);
  if (!definition?.item) {
    const names = listBlocks()
      .filter((b) => b.item)
      .map((b) => b.type)
      .join("、");
    throw new OpError("validation_failed", `没有可以挂事实的积木 ${block}，可用：${names}`);
  }
  const parsed = definition.item.safeParse(value);
  if (!parsed.success)
    throw new OpError("validation_failed", `${block}：${issuesText(parsed.error)}`);
  if (containsContact(parsed.data) || (text && containsContact(text))) {
    throw new OpError(
      "validation_failed",
      "内容里像是有微信、手机号或邮箱。联系方式请让本人在联系方式面板里填（ui.open_contact_settings），不要写进页面",
    );
  }
  return { definition, data: parsed.data as Record<string, unknown> };
}

type FactInit = {
  eventId: string | null;
  audience?: string;
  origin: Origin;
  src?: FactMeta["src"];
  quote?: string;
  card?: string;
  by: "ai" | "user";
  now: Date;
};

export function rowFor(
  userId: string,
  block: string,
  data: Record<string, unknown>,
  text: string,
  init: FactInit,
): FactRow {
  const definition = getBlock(block)!;
  const eventScoped = Boolean(definition.eventScoped) && init.eventId !== null;
  const row: FactRow = {
    id: newFactId(),
    userId,
    role: definition.role,
    blockType: block,
    text: text.trim().slice(0, 500),
    data,
    audience: (init.audience ?? (eventScoped ? "event" : "public")) as FactRow["audience"],
    aiUse: ["build", "match_rank", "match_cite"],
    eventId: eventScoped ? init.eventId : null,
    sourceKind: init.src?.kind ?? "interview",
    sourceRef: {
      src: init.src,
      origin: init.origin,
      quote: init.quote,
      card: init.card,
      by: init.by,
    } satisfies FactMeta,
    status: "draft",
    rev: 0,
    updatedAt: init.now,
  };
  return row;
}
