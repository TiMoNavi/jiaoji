export type Gesture = "want" | "skip";
export type Disposition = Gesture | "known" | "stale";
export type Deck = {
  seen: string[];
  skips: number;
  nudge: boolean;
  prompted: boolean;
  last?: { id: string; action: Disposition; previousSkips: number };
};
export const initialDeck: Deck = { seen: [], skips: 0, nudge: false, prompted: false };

export function swipeSide(x: number, y: number, ms: number): Gesture | undefined {
  const distance = Math.abs(x);
  if (distance <= Math.abs(y) * 1.2) return;
  const fast = distance > 40 && ms > 0 && distance / ms > 0.6;
  if (distance > 95 || fast) return x > 0 ? "want" : "skip";
}

export function advance(deck: Deck, id: string, action: Disposition): Deck {
  if (deck.seen.includes(id)) return deck;
  const skips = action === "skip" ? deck.skips + 1 : action === "stale" ? deck.skips : 0;
  const nudge = action === "skip" && skips >= 3 && !deck.prompted;
  return {
    seen: [...deck.seen, id],
    skips,
    nudge,
    prompted: deck.prompted || nudge,
    last: { id, action, previousSkips: deck.skips },
  };
}

export function restore(deck: Deck, id: string): Deck {
  if (deck.last?.id !== id || ["stale", "known"].includes(deck.last.action)) return deck;
  return {
    seen: deck.seen.slice(0, -1),
    skips: deck.last.previousSkips,
    nudge: false,
    prompted: deck.prompted,
  };
}
