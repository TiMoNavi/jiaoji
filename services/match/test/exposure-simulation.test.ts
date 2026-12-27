import { expect, it } from "vitest";
import { InMemoryExposure, decideExposure } from "../src/exposure";

const attendees = Array.from({ length: 200 }, (_, id) => id);
const name = (id: number) => "visitor-" + id;

function swipeTargets() {
  let seed = 20261227;
  const sent = attendees.map(() => new Set<number>());
  for (const sender of attendees) {
    // 同一对人只发一次。若对方先发过，请求会进入确认，不再产生第二条积压。
    const eligible = attendees.filter((id) => id !== sender && !sent[id]!.has(sender));
    for (let i = 0; i < 10; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const pick = Math.floor((seed / 2 ** 32) * eligible.length);
      sent[sender]!.add(eligible.splice(pick, 1)[0]!);
    }
  }
  return sent;
}

function compare(sent: Set<number>[]) {
  // 固定同一批已发出、未撤回、尚无人处理的无留言请求，单独比较积压判定。
  const state = new InMemoryExposure(0);
  for (const [sender, targets] of sent.entries()) {
    expect(targets.size).toBe(10);
    expect(targets.has(sender)).toBe(false);
    for (const target of targets) {
      if (sent[target]!.has(sender)) throw Error("不可双向重复计入");
      state.addRequest(name(target), "withoutMessage");
    }
  }
  const counts = attendees.map((id) => state.pendingRequests(name(id)));
  return {
    requests: counts.reduce((sum, count) => sum + count, 0),
    minimum: Math.min(...counts),
    maximum: Math.max(...counts),
    previousPaused: counts.filter((count) => count >= 5).length,
    currentPaused: attendees.filter((id) => decideExposure(name(id), state) === "pending_requests")
      .length,
  };
}

it("200 人各右滑 10 次，固定种子分配，旧规则暂停 194 人，新规则暂停 1 人", () => {
  expect(compare(swipeTargets())).toEqual({
    requests: 2000,
    minimum: 2,
    maximum: 20,
    previousPaused: 194,
    currentPaused: 1,
  });
});

it("200 人各右滑 10 次且均匀收件，旧规则全部暂停，新规则全部保留", () => {
  const balanced = attendees.map(
    (sender) => new Set(Array.from({ length: 10 }, (_, i) => (sender + i + 1) % attendees.length)),
  );
  expect(compare(balanced)).toEqual({
    requests: 2000,
    minimum: 10,
    maximum: 10,
    previousPaused: 200,
    currentPaused: 0,
  });
});
