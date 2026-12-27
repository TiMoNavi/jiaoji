import type { ProfileRuntime } from "./runtime";
import type { builderSessions } from "../db";
import type { Card, Draft, SessionRow } from "./types";
import { randomUUID } from "node:crypto";

export function cardsFor(session: SessionRow, draft: Draft) {
  const cards = (session.cards as Card[]) ?? [];
  const active = draft.selection;
  if (!active) return cards;
  return cards.filter(({ interview }) => {
    // 旧卡片可能来自当时的默认活动，无法验证来源时不展示、不代入本轮。
    if (interview === undefined) return false;
    if (!interview) return !active.event;
    return interview.id === active.event?.id && interview.admission === active.admissionId;
  });
}

export function pushCard(
  runtime: ProfileRuntime,
  session: typeof builderSessions.$inferSelect,
  type: Card["type"],
  body: Record<string, unknown>,
): Card {
  const { clock, selection } = runtime;

  const card: Card = {
    id: randomUUID(),
    type,
    at: clock().toISOString(),
    stage: session.stage,
    ...body,
    interview:
      selection?.event && selection.admissionId
        ? { id: selection.event.id, admission: selection.admissionId }
        : null,
  };
  const cards = ((session.cards as Card[]) ?? []).concat(card);
  session.cards = cards.slice(-CARD_LIMIT);
  return card;
}

const CARD_LIMIT = 40;
