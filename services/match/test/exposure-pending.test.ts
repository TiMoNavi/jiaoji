import { expect, it, vi } from "vitest";
import { DEFAULT_EXPOSURE, InMemoryExposure, decideExposure } from "../src/exposure";
import { createExposureLimits, type PendingSource } from "../src/exposure-redis";

const candidate = "visitor-1";
const query = {
  at: Date.UTC(2026, 11, 23, 8),
  eventId: "exhibition",
  viewerId: "visitor-2",
  candidates: [{ userId: candidate, tier: 1 }],
  limit: 1,
};

function groups(with_message: number, without_message: number) {
  return { with_message, without_message, count: with_message + without_message };
}

function fixture(
  counts: { count: number; with_message?: number; without_message?: number },
  config = DEFAULT_EXPOSURE,
) {
  const source: PendingSource = {
    async pendingIntroductions() {
      return { items: [{ user_id: candidate, ...counts }] };
    },
  };
  const redis = {
    mGet: vi.fn(async (keys: string[]) => keys.map(() => null)),
    eval: vi.fn(async () => [0]),
  };
  const limits = createExposureLimits(redis, source, "test:groups", config);
  const ledger = limits.dialogue(query.at);
  return { redis, limits, ledger };
}

it("未处理的 4 条留言和 19 次无留言右滑互不挤占，任一组满即停，处理后恢复", () => {
  const state = new InMemoryExposure(0);
  for (let i = 0; i < 4; i++) state.addRequest(candidate, "withMessage");
  for (let i = 0; i < 19; i++) state.addRequest(candidate, "withoutMessage");
  expect(state.pendingRequests(candidate)).toBe(23);
  for (const kind of ["withMessage", "withoutMessage"] as const) {
    expect(decideExposure(candidate, state)).toBeUndefined();
    state.addRequest(candidate, kind);
    expect(decideExposure(candidate, state)).toBe("pending_requests");
    state.resolveRequest(candidate, kind);
    expect(decideExposure(candidate, state)).toBeUndefined();
  }
});

for (const surface of ["discover", "team", "dialogue"] as const) {
  it(surface + " 在两条边界暂停和恢复，只为能推荐的人记账", async () => {
    const counts = groups(4, 19);
    const { redis, limits } = fixture(counts);
    const check = async (withMessage: number, withoutMessage: number, visible: boolean) => {
      Object.assign(counts, groups(withMessage, withoutMessage));
      expect(await limits.claim({ ...query, surface })).toEqual({
        ids: visible ? [candidate] : [],
        unavailable: false,
      });
    };
    await check(4, 19, true);
    await check(4, 20, false);
    await check(5, 19, false);
    await check(4, 19, true);
    await check(5, 0, false);
    await check(4, 0, true);
    expect(redis.eval).toHaveBeenCalledTimes(3);
  });
}

it("对话预读和最终展示分别复查，补留言会换组，处理中随时可能跨线", async () => {
  const counts = groups(4, 19);
  const { ledger, redis } = fixture(counts);
  await ledger.load!([candidate]);
  expect(ledger.pendingRequests(candidate)).toBe(23);
  expect(decideExposure(candidate, ledger)).toBeUndefined();
  Object.assign(counts, groups(5, 18));
  expect(await ledger.recordExposure([candidate], query.at)).toEqual([]);
  await ledger.load!([candidate]);
  expect(decideExposure(candidate, ledger)).toBe("pending_requests");
  expect(redis.eval).not.toHaveBeenCalled();
  Object.assign(counts, groups(4, 18));
  await ledger.load!([candidate]);
  expect(decideExposure(candidate, ledger)).toBeUndefined();
  expect(await ledger.recordExposure([candidate], query.at)).toEqual([candidate]);
});

it("两种阈值都可调，内存、对话预读和实际展示保持一致", async () => {
  const config = { ...DEFAULT_EXPOSURE, pendingRequestCap: 7, pendingWithoutMessageCap: 2 };
  const counts = groups(6, 1);
  const { ledger } = fixture(counts, config);
  const state = new InMemoryExposure(0);
  for (let i = 0; i < 6; i++) state.addRequest(candidate);
  state.addRequest(candidate, "withoutMessage");
  const check = async (allowed: boolean) => {
    await ledger.load!([candidate]);
    const reason = allowed ? undefined : "pending_requests";
    expect(decideExposure(candidate, state, config)).toBe(reason);
    expect(decideExposure(candidate, ledger)).toBe(reason);
    expect(await ledger.recordExposure([candidate], query.at)).toEqual(allowed ? [candidate] : []);
  };
  await check(true);
  state.addRequest(candidate, "withoutMessage");
  Object.assign(counts, groups(6, 2));
  await check(false);
  state.resolveRequest(candidate, "withoutMessage");
  state.addRequest(candidate, "withMessage");
  Object.assign(counts, groups(7, 1));
  await check(false);
});

it.each([
  { count: 4, with_message: 4 },
  { count: 4, without_message: 4 },
  { count: 4, with_message: 5, without_message: 0 },
  groups(-1, 3),
  groups(3, -1),
  groups(1.5, 0.5),
])("分组缺项、总数不符或非法计数不能当成零 %o", async (counts) => {
  const { ledger, redis, limits } = fixture(counts);
  expect(await limits.claim({ ...query, surface: "discover" })).toEqual({
    ids: [],
    unavailable: true,
  });
  await ledger.load!([candidate]);
  expect(decideExposure(candidate, ledger)).toBe("pending_requests");
  expect(await ledger.recordExposure([candidate], query.at)).toEqual([]);
  expect(redis.eval).not.toHaveBeenCalled();
});

it("只给总数的旧来源保持五条暂停", async () => {
  const counts = { count: 4 };
  const { limits } = fixture(counts);
  const claim = () => limits.claim({ ...query, surface: "discover" });
  expect((await claim()).ids).toEqual([candidate]);
  counts.count++;
  expect(await claim()).toEqual({ ids: [], unavailable: false });
});
