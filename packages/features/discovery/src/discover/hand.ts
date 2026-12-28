import { useCallback, useMemo, useState } from "react";
import type { DiscoveryPerson } from "@jiaoji/schema";
import {
  advance,
  initialDeck,
  restore,
  skipJournal,
  type Deck,
  type Disposition,
} from "./deck-state";
import type { Summary } from "./mail";
import type { Route } from "./route";
import type { Ready } from "./load";
import { ApiFailure } from "@jiaoji/api-client";
import { revoked } from "./portrait";
import { reactTo } from "./requests";

const saved = new WeakMap<object, Deck>();
const journals = new WeakMap<object, ReturnType<typeof skipJournal>>();

function journalFor(batch: object) {
  const existing = journals.get(batch);
  if (existing) return existing;
  const journal = skipJournal(
    (error) => revoked(error) || (error instanceof ApiFailure && error.code === "unauthorized"),
  );
  journals.set(batch, journal);
  return journal;
}
function useSteps(page: Ready) {
  const batch = page.batchKey ?? page.feed;
  const read = useCallback(() => saved.get(batch) ?? initialDeck, [batch]);
  const [state, render] = useState(read);
  const change = useCallback(
    (fn: (old: Deck) => Deck) => {
      const next = fn(read());
      saved.set(batch, next);
      render(next);
    },
    [batch, read],
  );
  const undo = useCallback((id: string) => change((previous) => restore(previous, id)), [change]);
  const dismiss = useCallback(
    () => change((previous) => ({ ...previous, nudge: false })),
    [change],
  );
  return { batch, read, state, change, undo, dismiss };
}

export function peopleOf(page: Ready) {
  return page.feed.items.flatMap((row) => (row.kind === "person" ? [row.person] : []));
}

export function cardSkips(event: string, people: DiscoveryPerson[], batch: object) {
  function saveLast({ last }: Deck) {
    if (last?.action !== "skip") return;
    const previous = people.find((row) => row.id === last.id);
    if (!previous) return;
    return journalFor(batch).save(previous.recommendation_id, () =>
      reactTo(event, previous, "skip"),
    );
  }

  function commit(deck: Deck) {
    // 与继续刷下一张一样，离开前最后一次左滑一旦交出，就不能在本地单独撤回。
    const next = saveLast(deck) ? { ...deck, last: undefined, nudge: false } : deck;
    return { next, pending: journalFor(batch).flush() };
  }
  return { saveLast, commit };
}

function useMoves(page: Ready, people: DiscoveryPerson[], notify: (message: string) => void) {
  const { batch, state, read, change, undo, dismiss } = useSteps(page);
  const event = page.route.event;
  const skips = useMemo(() => cardSkips(event, people, batch), [event, people, batch]);
  function commitSkip() {
    const { next, pending } = skips.commit(read());
    change(() => next);
    return pending;
  }
  const take = useCallback(
    (id: string, action: Disposition) => {
      const current = read();
      if (current.seen.includes(id)) return;
      void skips.saveLast(current)?.then((result) => {
        if (result === "stale") notify("有一条推荐已失效，请刷新本场推荐。");
        if (result === "retry") notify("有一次跳过未能保存。换批或去星球时会重新保存。");
      });
      change((previous) => advance(previous, id, action));
    },
    [change, skips, read, notify],
  );
  return { state, take, undo, dismiss, commitSkip };
}

export type Arrival = { id: string; grantId: string };

/** 普通刷卡也带上本场未入选推荐的来信。筛选或队伍招募只在原来的人选里处理来信。 */
export function visibleCards(
  route: Route,
  people: DiscoveryPerson[],
  seen: string[],
  mail?: Summary,
) {
  const delivered = new Set(people.map((row) => row.id));
  const general =
    route.via === "discover" && !route.checkedIn && !route.unteamed && !route.direction;
  const incoming: Arrival[] = [];
  if (!route.kind || route.kind === "person") {
    for (const [id, grantId] of mail?.incoming ?? []) {
      if (general || delivered.has(id)) incoming.push({ id, grantId });
    }
  }
  const candidates = people.filter(
    (row) =>
      !mail?.incoming.has(row.id) && !mail?.outgoing.has(row.id) && !mail?.connected.has(row.id),
  );
  const waiting = incoming.filter((row) => !seen.includes(row.id));
  const available = candidates.filter((row) => !seen.includes(row.id));
  const remaining = available.length + waiting.length;
  return {
    arrival: waiting.at(0),
    person: waiting.length ? undefined : available.at(0),
    remaining,
    total: remaining + seen.length,
  };
}

export function leavingCurrentCard(
  cards: Pick<ReturnType<typeof visibleCards>, "arrival" | "person">,
  leavingId?: string,
) {
  return !!leavingId && (cards.arrival?.id ?? cards.person?.id) === leavingId;
}

export function useHand(page: Ready, people: DiscoveryPerson[], mail?: Summary) {
  const [note, notify] = useState("");
  const { state, take, undo, dismiss, commitSkip } = useMoves(page, people, notify);
  const cards = visibleCards(page.route, people, state.seen, mail);
  const { person, arrival } = cards;
  const next = useCallback((id: string) => take(id, "want"), [take]);
  const skip = () => (arrival ? take(arrival.id, "defer") : person && take(person.id, "skip"));
  const unskip = () => {
    const last = state.last;
    if (last && (last.action === "skip" || last.action === "defer")) undo(last.id);
  };
  const expire = useCallback(() => {
    if (person) take(person.id, "stale");
    notify("这条推荐已失效，请先核对收件箱。");
  }, [person, take]);
  return {
    ...cards,
    state,
    restored: state !== initialDeck && !state.last,
    note,
    notify,
    skip,
    expire,
    next,
    known: (id: string) => take(id, "known"),
    unskip,
    dismiss,
    commitSkip,
  };
}
