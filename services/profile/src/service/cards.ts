import type { ProfileRuntime } from "./runtime";
import type { builderSessions } from "../db";
import type { Card } from "./types";
import { randomUUID } from "node:crypto";

export function pushCard(
  runtime: ProfileRuntime,
  session: typeof builderSessions.$inferSelect,
  type: Card["type"],
  body: Record<string, unknown>,
): Card {
  const { clock } = runtime;

  const card: Card = {
    id: randomUUID(),
    type,
    at: clock().toISOString(),
    stage: session.stage,
    ...body,
  };
  const cards = ((session.cards as Card[]) ?? []).concat(card);
  session.cards = cards.slice(-CARD_LIMIT);
  return card;
}

const CARD_LIMIT = 40;
