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

it("有留言和无留言申请合计到 20 条即停，处理任一条后恢复", () => {
  const state = new InMemoryExposure(0);
  for (let i = 0; i < 4; i++) state.addRequest(candidate, "withMessage");
  for (let i = 0; i < 15; i++) state.addRequest(candidate, "withoutMessage");
  expect(state.pendingRequests(candidate)).toBe(19);
  for (const kind of ["withMessage", "withoutMessage"] as const) {
    expect(decideExposure(candidate, state)).toBeUndefined();
    state.addRequest(candidate, kind);
    expect(decideExposure(candidate, state)).toBe("pending_requests");
    state.resolveRequest(candidate, kind);
    expect(decideExposure(candidate, state)).toBeUndefined();
  }
});

for (const surface of ["discover", "team", "dialogue"] as const) {
  it(surface + " 按同一积压上限暂停和恢复，只为能推荐的人记账", async () => {
    const counts = groups(4, 15);
    const { redis, limits } = fixture(counts);
    const check = async (withMessage: number, withoutMessage: number, visible: boolean) => {
      Object.assign(counts, groups(withMessage, withoutMessage));
      expect(await limits.claim({ ...query, surface })).toEqual({
        ids: visible ? [candidate] : [],
        unavailable: false,
      });
    };
    await check(4, 15, true);
    await check(4, 16, false);
    await check(5, 15, false);
    await check(5, 14, true);
    await check(5, 0, true);
    await check(19, 0, true);
    await check(20, 0, false);
    await check(0, 20, false);
    await check(0, 19, true);
    expect(redis.eval).toHaveBeenCalledTimes(5);
  });
}

it("对话预读和最终展示分别复查，补一句不改变总数，新申请可能跨线", async () => {
  const counts = groups(4, 15);
  const { ledger, redis } = fixture(counts);
  await ledger.load!([candidate]);
  expect(ledger.pendingRequests(candidate)).toBe(19);
  expect(decideExposure(candidate, ledger)).toBeUndefined();
  Object.assign(counts, groups(5, 14));
  await ledger.load!([candidate]);
  expect(decideExposure(candidate, ledger)).toBeUndefined();
  Object.assign(counts, groups(6, 14));
  expect(await ledger.recordExposure([candidate], query.at)).toEqual([]);
  await ledger.load!([candidate]);
  expect(decideExposure(candidate, ledger)).toBe("pending_requests");
  expect(redis.eval).not.toHaveBeenCalled();
  Object.assign(counts, groups(4, 14));
  await ledger.load!([candidate]);
  expect(decideExposure(candidate, ledger)).toBeUndefined();
  expect(await ledger.recordExposure([candidate], query.at)).toEqual([candidate]);
});

it("统一阈值可调，内存、对话预读和实际展示保持一致", async () => {
  const config = { ...DEFAULT_EXPOSURE, pendingRequestCap: 8 };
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

it("只给总数的旧来源也按二十条暂停", async () => {
  const counts = { count: 19 };
  const { limits } = fixture(counts);
  const claim = () => limits.claim({ ...query, surface: "discover" });
  expect((await claim()).ids).toEqual([candidate]);
  counts.count++;
  expect(await claim()).toEqual({ ids: [], unavailable: false });
});
