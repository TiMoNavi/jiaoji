import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { check, room, sample } from "./fixtures/refresh";

function latch() {
  let open!: () => void;
  const wait = new Promise<void>((done) => {
    open = done;
  });
  return { wait, open };
}

async function staleJob() {
  const state = room();
  const { cache, event, viewer, candidate, compute, promote } = state;
  const entered = latch(),
    release = latch();
  compute.mockImplementationOnce(async () => {
    entered.open();
    await release.wait;
    return sample(event, viewer, candidate);
  });
  await cache.watch(event, viewer);
  await promote();
  const pending = cache.poll();
  await Promise.race([
    entered.wait,
    pending.then(() => {
      throw Error("没有领到首个任务");
    }),
  ]);
  return { ...state, pending, release: release.open };
}

check("旧计算晚于换时段返回，也不能盖掉新结果", async () => {
  const { cache, event, viewer, candidate, compute, release, pending, drain } = await staleJob();
  try {
    const current = sample(event, viewer, candidate, 2);
    compute.mockResolvedValue(current);
    await cache.changed(event);
    await drain();
    release();
    await pending;
    expect(await cache.read(event, viewer)).toEqual(current);
  } finally {
    release();
  }
});

check("实例在租期内崩溃，另一实例等租期过后接手，迟来的旧任务不复活", async () => {
  const { event, viewer, candidate, compute, connect, advance, promote, release, pending } =
    await staleJob();
  const next = connect();
  try {
    expect(await next.poll()).toBe(0);
    advance(60_000);
    await promote();
    const current = sample(event, viewer, candidate, 3);
    compute.mockResolvedValue(current);
    expect(await next.poll()).toBe(1);
    release();
    await pending;
    expect(await next.read(event, viewer)).toEqual(current);
  } finally {
    release();
  }
});

check("超时取消计算，异常不泄露输入，延时后能重试", async () => {
  const { cache, event, viewer, compute, promote, advance, drain } = room(50);
  let signal: AbortSignal | undefined;
  compute.mockImplementationOnce(async (_e, _v, token) => {
    signal = token;
    await new Promise<void>((done) => token.addEventListener("abort", () => done()));
    throw Error("不能打印的测试原文");
  });
  await cache.watch(event, viewer);
  await promote();
  await expect(cache.poll()).rejects.toThrow("推荐预计算");
  expect(signal?.aborted).toBe(true);
  expect(await drain()).toBe(0);
  advance(60_000);
  await drain();
  expect(await cache.read(event, viewer)).not.toBeNull();
  expect(compute).toHaveBeenCalledTimes(2);
});

check("注销与正在计算的首次入选相撞，不留下候选人旧结果", async () => {
  const { cache, event, viewer, candidate, release, pending } = await staleJob();
  try {
    await cache.eraseUser(candidate);
    release();
    await pending;
    expect(await cache.read(event, viewer)).toBeNull();
  } finally {
    release();
  }
});

check("清场后旧任务不再落缓存，另一场照常可读", async () => {
  const { cache, event, viewer, drain, release, pending, names } = await staleJob();
  const other = randomUUID();
  try {
    await cache.watch(other, viewer);
    await drain();
    await cache.eraseEvent(event);
    await cache.eraseEvent(event);
    release();
    await pending;
    expect(await cache.read(other, viewer)).not.toBeNull();
    expect((await names()).join()).not.toContain(event);
    expect(await drain()).toBe(0);
  } finally {
    release();
  }
});

check("注销主动清除本人及他人缓存里的旧卡，复跑不影响第三人", async () => {
  const { cache, event, viewer, candidate, compute, drain, names } = room();
  const other = randomUUID(),
    peer = randomUUID();
  compute.mockImplementation(async (e, v) =>
    sample(e, v, e === event && v !== candidate ? candidate : peer),
  );
  await cache.watch(event, viewer);
  await cache.watch(event, candidate);
  await cache.watch(other, viewer);
  await drain();
  await cache.eraseUser(candidate);
  await cache.eraseUser(candidate);
  expect(await cache.read(event, viewer)).toBeNull();
  expect(await cache.read(other, viewer)).not.toBeNull();
  expect((await names()).join()).not.toContain(candidate);
  compute.mockImplementation(async (e, v) => sample(e, v, peer));
  expect(await drain()).toBe(1);
  expect(compute.mock.lastCall?.[1]).toBe(viewer);
  expect((await cache.read(event, viewer))?.candidates[0]?.userId).toBe(peer);
});

check("缓存只留编号、版本和摘要，多余的自由文字、联系人和理由均不入库", async () => {
  const { cache, event, viewer, candidate, compute, drain, redis, names } = room();
  const source = sample(event, viewer, candidate);
  const note = "虚构的私密采购需求";
  const contact = "fictional@example.invalid";
  const unsafe = {
    ...source,
    title: note,
    candidates: source.candidates.map((row) => ({
      ...row,
      reason: note,
      contact,
      snapshot: {
        ...row.snapshot,
        original: note,
        viewer: { ...row.snapshot.viewer, name: contact },
      },
    })),
  };
  compute.mockResolvedValue(unsafe);
  await cache.watch(event, viewer);
  await drain();
  expect(await cache.read(event, viewer)).toEqual(source);
  for (const key of await names()) {
    const data = await redis.dump(key);
    expect(data).not.toContain(contact);
    expect(data).not.toContain(note);
  }
});

check("不允许候选错场或把自由文字塞到版本摘要，异常数据不写缓存", async () => {
  const { cache, event, viewer, candidate, compute, promote } = room();
  const invalid = sample(randomUUID(), viewer, candidate);
  invalid.candidates[0]!.snapshot.revision = "错误的引用依据";
  compute.mockResolvedValue(invalid);
  await cache.watch(event, viewer);
  await promote();
  await expect(cache.poll()).rejects.toThrow("推荐预计算");
  expect(await cache.read(event, viewer)).toBeNull();
});

check("后续查看不会把已过活跃期限的另一位查看者留在名单与待办中", async () => {
  const { cache, event, viewer, advance, redis, base, drain } = room();
  const next = randomUUID();
  await cache.watch(event, viewer);
  advance(30 * 60_000);
  await cache.watch(event, next);
  expect(await redis.zscore(base + ":viewers:" + event, viewer)).toBeNull();
  expect(await redis.zscore(base + ":jobs:" + event, viewer)).toBeNull();
  expect(await drain()).toBe(1);
});

check("启动后关闭服务会中断正在计算的回调，另一实例可接手", async () => {
  const { cache, compute, event, viewer, promote, advance, drain } = room(2_000);
  const entered = latch();
  let stopped = false;
  compute.mockImplementationOnce(async (_e, _v, signal) => {
    entered.open();
    await new Promise<void>((done) => signal.addEventListener("abort", () => done()));
    stopped = true;
    return null;
  });
  await cache.watch(event, viewer);
  await promote();
  const stop = cache.start();
  await entered.wait;
  let timer: NodeJS.Timeout | undefined;
  const closing = stop();
  try {
    await Promise.race([
      closing,
      new Promise<never>((_, fail) => {
        timer = setTimeout(() => fail(new Error("关闭未取消计算")), 750);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    await closing;
  }
  expect(stopped).toBe(true);
  advance(60_000);
  await drain();
  expect(await cache.read(event, viewer)).not.toBeNull();
});

check("损坏或错场的缓存不会被读取，仍能自动排队重算", async () => {
  const { cache, event, viewer, candidate, drain, redis, base } = room();
  await cache.watch(event, viewer);
  await drain();
  const value = base + ":value:" + event + ":" + viewer;
  for (const unsafe of ["不是 JSON", JSON.stringify(sample(randomUUID(), viewer, candidate))]) {
    await redis.set(value, unsafe, "PX", 5_000);
    expect(await cache.read(event, viewer)).toBeNull();
    expect(await drain()).toBe(1);
    expect(await cache.read(event, viewer)).not.toBeNull();
  }
});

check("临近退出活跃名单时才落下的结果，缓存不能超过本轮查看期限", async () => {
  const { cache, event, viewer, advance, drain, redis, base } = room();
  await cache.watch(event, viewer);
  advance(30 * 60_000 - 5_000);
  await drain();
  const key = base + ":value:" + event + ":" + viewer;
  const left = await redis.pttl(key);
  expect(left).toBeGreaterThan(0);
  expect(left).toBeLessThanOrEqual(5000);
});
