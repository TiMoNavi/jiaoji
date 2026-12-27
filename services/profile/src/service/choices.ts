import { availableToBuilder } from "./interview-policy";
import { checkTextEdit, requireProfileBlock } from "./editor-policy";
import { OpError, type Card, type Draft, type ProposeContext, type SessionRow } from "./types";
import { getBlock, type LensConfig, type ProposeResult } from "@jiaoji/schema";
import { metaOf, type FactRow } from "../model";
import { meta, rowFor, touch, validateItem } from "./facts";
import { place } from "./layout";
import type { builderSessions } from "../db";

function choicesOf(card: Card) {
  return (
    (card.questions as Array<{
      options: Array<{
        label: string;
        writes?: { block: string; value: Record<string, unknown>; text: string };
      }>;
    }>) ?? []
  ).flatMap((question) => question.options);
}

function choiceWrite(card: Card, options: ReturnType<typeof choicesOf>, label: string) {
  const option = options.find((option) => option.label === label);
  if (!option)
    throw new OpError(
      "validation_failed",
      `卡片 ${card.id} 上没有选项「${label}」，可选：${options.map((option) => option.label).join("、")}`,
    );
  if (!option.writes)
    throw new OpError("validation_failed", `选项「${label}」没有 writes，请用 add 按他的话写`);
  return option.writes;
}

type ChoiceContext = {
  userId: string;
  session: SessionRow;
  draft: Draft;
  lens: LensConfig;
  eventId: string | null;
  card: Card;
  proposer: ProposeContext;
  now: Date;
  refs?: Map<string, string>;
};

function choiceSource({ turn }: ProposeContext) {
  return { kind: "interview" as const, ...(turn === undefined ? {} : { turn }) };
}

function replaceChoice(
  { now, draft, card, proposer, session }: ChoiceContext,
  current: FactRow,
  label: string,
  data: Record<string, unknown>,
  text: string,
) {
  if (proposer.actor === "ai" && !availableToBuilder(current, session.firstStep?.materialIds))
    throw new OpError("forbidden", "请本人在页面上更新此项");
  if (proposer.actor === "ai" && metaOf(current).by === "user")
    throw new OpError("user_locked", "本人已修改此项，不能通过选项卡代为改动。");
  checkTextEdit(current.data);
  current.data = data;
  current.text = text.trim().slice(0, 500);
  current.status = "confirmed";
  current.sourceKind = "interview";
  meta(current, {
    origin: "picked",
    src: choiceSource(proposer),
    original: undefined,
    quote: `选了：${label}`,
    card: card.id,
    by: "user",
    confirmedAt: now.toISOString(),
  });
  touch(draft, current, now);
  return current;
}

function writeChoice(
  selection: ChoiceContext,
  options: ReturnType<typeof choicesOf>,
  label: string,
) {
  const { card, draft, userId, eventId, now, lens, proposer, refs } = selection;
  const write = choiceWrite(card, options, label);
  requireProfileBlock(write.block);
  checkTextEdit(write.value);
  const { data } = validateItem(write.block, structuredClone(write.value), write.text);
  // 只能有一条的积木（封面、这次来）已经有了：本人点选就是要换成这一条，改写原来那条而不是报错
  const existing =
    getBlock(write.block)?.cardinality === "one"
      ? draft.nodes.find((n) => n.type === write.block)?.factIds[0]
      : undefined;
  const current = existing ? draft.rows.get(existing) : undefined;
  if (current) return replaceChoice(selection, current, label, data, write.text);
  const row = rowFor(userId, write.block, data, write.text, {
    eventId,
    origin: "picked",
    src: choiceSource(proposer),
    quote: `选了：${label}`,
    card: card.id,
    by: "user",
    now,
  });
  place(draft, lens, row, undefined, refs);
  row.status = "confirmed";
  meta(row, { confirmedAt: now.toISOString() });
  touch(draft, row, now);
  return row;
}

/** 把选项卡上点中的选项原样写进页面（origin = picked，直接生效） */
export function pickInto(
  userId: string,
  session: typeof builderSessions.$inferSelect,
  draft: Draft,
  lens: LensConfig,
  eventId: string | null,
  card: Card,
  choices: string[],
  proposer: ProposeContext,
  now: Date,
  refs?: Map<string, string>,
) {
  const options = choicesOf(card);
  const selection = { userId, session, draft, lens, eventId, card, proposer, now, refs };
  const done = new Set(card.answered ?? []);
  const applied: Array<Partial<ProposeResult["applied"][number]>> = [];
  const notes: string[] = [];
  const rows: FactRow[] = [];
  for (const label of choices) {
    if (done.has(label)) {
      notes.push(`「${label}」已经写进页面了`);
      continue;
    }
    const row = writeChoice(selection, options, label);
    rows.push(row);
    done.add(label);
    applied.push({ fact_id: row.id as never, choice: label });
  }
  card.answered = [...done];
  session.cards = ((session.cards as Card[]) ?? []).map((c) => (c.id === card.id ? card : c));
  return { applied, notes, rows };
}
