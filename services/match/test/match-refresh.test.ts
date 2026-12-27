import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { check, room, sample } from "./fixtures/refresh";

check("冷启动只登记一次，真正计算留在 worker 派发后，同人多次取卡不会重复计算", async () => {
  const { cache, event, viewer, compute, promote, redis, base, names } = room();
  const read = () => cache.read(event, viewer);
  expect(await Promise.all([read(), read()])).toEqual([null, null]);
  await cache.watch(event, viewer);
  expect(await cache.poll()).toBe(0);
  expect(compute).not.toHaveBeenCalled();
  expect(await promote()).toEqual([event]);
  expect(await Promise.all([cache.poll(), cache.poll()]).then((a) => a.sort())).toEqual([0, 1]);
  const expected = await compute.mock.results[0]!.value;
  expect(await read()).toEqual(expected);
  expect(await read()).toEqual(expected);
  expect(await redis.zcard(base + ":due")).toBe(0);
  expect(await redis.zcard(base + ":ready")).toBe(0);
  expect(compute).toHaveBeenCalledTimes(1);
  for (const key of await names()) expect(await redis.pttl(key), key).toBeGreaterThan(0);
});

check("本人需要变更、候选画像更新和手动切段立即清除旧版，重复事件不排第二次", async () => {
  const { cache, event, viewer, candidate, compute, drain } = room();
  await cache.watch(event, viewer);
  await drain();
  const next = sample(event, viewer, candidate, 2);
  compute.mockResolvedValue(next);
  const change = randomUUID();
  await cache.changed(event, change);
  expect(await cache.read(event, viewer)).toBeNull();
  await drain();
  expect(await cache.read(event, viewer)).toEqual(next);
  await cache.changed(event, change);
  expect(await drain()).toBe(0);
  await cache.profileChanged(candidate, randomUUID());
  expect(await cache.read(event, viewer)).toBeNull();
  await drain();
  const switched = { ...next, phaseId: "demo", phaseVersion: 3 };
  compute.mockResolvedValue(switched);
  await cache.changed(event);
  expect(await cache.read(event, viewer)).toBeNull();
  await drain();
  expect(await cache.read(event, viewer)).toEqual(switched);
  expect(compute).toHaveBeenCalledTimes(4);
});

check("尚未打开推荐的候选首次发布，由入场列表刷新本场，其他场不受影响", async () => {
  const { cache, event, viewer, drain, compute } = room();
  const other = randomUUID();
  await Promise.all([cache.watch(event, viewer), cache.watch(other, viewer)]);
  await drain();
  expect(compute).toHaveBeenCalledTimes(2);
  await cache.profileChanged(randomUUID(), randomUUID(), [event, event]);
  expect(await cache.read(event, viewer)).toBeNull();
  expect(await cache.read(other, viewer)).not.toBeNull();
  await drain();
  expect(compute).toHaveBeenCalledTimes(3);
});

check("新增 10 人触发，继续增长合并到 5 分钟边界，重复人数不多算", async () => {
  const { cache, event, viewer, advance, compute, drain } = room();
  await cache.watch(event, viewer);
  await drain();
  const attendance = (count: number) => cache.attendance(event, count);
  await attendance(9);
  expect(await drain()).toBe(0);
  await attendance(10);
  await attendance(10);
  await drain();
  expect(compute).toHaveBeenCalledTimes(2);
  await attendance(20);
  await attendance(29);
  await attendance(40);
  advance(299_999);
  expect(await drain()).toBe(0);
  advance(1);
  await drain();
  expect(compute).toHaveBeenCalledTimes(3);
  await attendance(40);
  await attendance(36);
  await attendance(49);
  advance(300_000);
  expect(await drain()).toBe(0);
  await attendance(50);
  await drain();
  expect(compute).toHaveBeenCalledTimes(4);
});

check("无资格不保存，也不再接收后续重算；重新入场后可从冷启动恢复", async () => {
  const { cache, event, viewer, compute, drain } = room();
  compute.mockResolvedValueOnce(null);
  await cache.watch(event, viewer);
  await drain();
  await cache.changed(event);
  expect(await drain()).toBe(0);
  expect(await cache.read(event, viewer)).toBeNull();
  await drain();
  expect(await cache.read(event, viewer)).not.toBeNull();
});
