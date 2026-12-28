export type Gesture = "want" | "skip";
export type Disposition = Gesture | "known" | "stale" | "defer";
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
  if (deck.last?.id !== id || !["skip", "defer"].includes(deck.last.action)) return deck;
  return {
    seen: deck.seen.slice(0, -1),
    skips: deck.last.previousSkips,
    nudge: false,
    prompted: deck.prompted,
  };
}

type Save = () => Promise<void>;
type SkipIssue = "retry" | "stale";
type SkipStatus = "saved" | SkipIssue;

// 失效的推荐不能再提交。即使离开弹窗，也得重新核对本场才能去星球。
export function skipJournal(expired: (error: unknown) => boolean) {
  const unsaved = new Map<string, Save>();
  const saving = new Map<string, Promise<SkipStatus>>();
  const saved = new Set<string>();
  const stale = new Set<string>();

  function save(id: string, write: Save): Promise<SkipStatus> {
    const current = saving.get(id);
    if (current) return current;
    if (saved.has(id)) return Promise.resolve("saved");
    if (stale.has(id)) return Promise.resolve("stale");
    unsaved.set(id, write);
    const pending = Promise.resolve()
      .then(write)
      .then<SkipStatus, SkipStatus>(
        () => {
          unsaved.delete(id);
          saved.add(id);
          return "saved";
        },
        (error) => {
          if (!expired(error)) return "retry";
          unsaved.delete(id);
          stale.add(id);
          return "stale";
        },
      )
      .finally(() => saving.delete(id));
    saving.set(id, pending);
    return pending;
  }
  function flush(): Promise<SkipStatus> | undefined {
    if (!unsaved.size && !stale.size) return;
    const remaining = Array.from(unsaved, ([id, write]) => save(id, write));
    return Promise.all(remaining).then((results) =>
      stale.size ? "stale" : results.includes("retry") ? "retry" : "saved",
    );
  }
  return { save, flush };
}

// 网络慢时多次点搜索也只交接一次。若已经滑了下一张或离开页面，就不执行旧的跳转。
export function skipDeparture() {
  let active: object | undefined;
  function start(
    save: () => Promise<SkipStatus> | undefined,
    visit: () => void | boolean,
    fail: (issue: SkipIssue) => void,
  ) {
    if (active) return;
    const ticket = {};
    active = ticket;
    function finish(result: SkipStatus) {
      if (active !== ticket) return;
      if (result !== "saved") {
        active = undefined;
        fail(result);
      } else if (visit() === false) {
        // 浏览器没有保存原话时仍留在卡片页，可以重新进入。
        active = undefined;
      }
    }
    const work = save();
    if (work) void work.then(finish, () => finish("retry"));
    else finish("saved");
  }
  return {
    start,
    reload(refresh: () => void) {
      if (active) return;
      active = {};
      refresh();
    },
    cancel: () => {
      active = undefined;
    },
  };
}
