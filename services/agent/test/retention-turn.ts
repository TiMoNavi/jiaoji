// 内存版 Redis 只模拟两个原子操作，未持有锁时不能覆盖本轮委派。
export function applyTurn(records: Map<string, string>, keys: string[], args: string[]) {
  const [lock, retired, grant] = keys;
  if (records.get(lock!) !== args[0]) return 0;
  if (!grant) return Number(records.delete(lock!));
  if (records.has(retired!)) return 0;
  records.set(grant, args[1]!);
  return 1;
}
