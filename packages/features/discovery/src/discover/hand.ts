import { useCallback, useState } from "react";
import type { DiscoveryPerson } from "@jiaoji/schema";
import { advance, initialDeck, restore, type Deck, type Disposition } from "./deck-state";
import type { Ready } from "./load";
import { reactTo } from "./requests";

const saved = new WeakMap<object, Deck>();
function useSteps(page: Ready) {
  const batch = page.batchKey ?? page.feed;
  const [state, render] = useState(() => saved.get(batch) ?? initialDeck);
  const change = useCallback(
    (fn: (old: Deck) => Deck) => {
      const next = fn(saved.get(batch) ?? initialDeck);
      saved.set(batch, next);
      render(next);
    },
    [batch],
  );
  const undo = useCallback((id: string) => change((previous) => restore(previous, id)), [change]);
  const dismiss = useCallback(
    () => change((previous) => ({ ...previous, nudge: false })),
    [change],
  );
  return { state, change, undo, dismiss };
}

export function peopleOf(page: Ready) {
  return page.feed.items.flatMap((row) => (row.kind === "person" ? [row.person] : []));
}

function useCommit(
  people: DiscoveryPerson[],
  last: Deck["last"],
  event: string,
  notify: (message: string) => void,
) {
  // 跳过在下一张也做出选择后才落库，上一张因此可以撤回。
  return useCallback(async () => {
    if (last?.action !== "skip") return;
    const previous = people.find((row) => row.id === last?.id);
    if (!previous) return;
    try {
      await reactTo(event, previous, "skip");
    } catch {
      notify("已在这一批跳过，但偏好未保存。请稍后重新查看。");
    }
  }, [people, last, event, notify]);
}
export function useHand(page: Ready, people: DiscoveryPerson[], sent?: Map<string, string>) {
  const { state, change, undo, dismiss } = useSteps(page);
  const [note, notify] = useState("");
  const available = people.filter(
    (person) => !state.seen.includes(person.id) && !sent?.has(person.id),
  );
  const person = available.at(0);
  const commitSkip = useCommit(people, state.last, page.route.event, notify);
  const take = useCallback(
    (id: string, action: Disposition) => {
      if (state.seen.includes(id)) return;
      void commitSkip();
      change((previous) => advance(previous, id, action));
    },
    [change, commitSkip, state.seen],
  );
  const next = useCallback((id: string) => take(id, "want"), [take]);
  const skip = () => person && take(person.id, "skip");
  const unskip = () => state.last?.action === "skip" && undo(state.last.id);
  const expire = useCallback(() => {
    if (person) take(person.id, "stale");
    notify("这条推荐已失效，已为你移除。");
  }, [person, take]);
  return {
    person,
    state,
    restored: state !== initialDeck && !state.last,
    note,
    notify,
    remaining: available.length,
    skip,
    expire,
    next,
    known: (id: string) => take(id, "known"),
    undo,
    unskip,
    dismiss,
    commitSkip,
  };
}
