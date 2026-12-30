export type Summary = { id: string; detail: string };
export type Change = { id: string; time: string };

/** 只存发生更新的栏目与读取时间。显示时重新按当前授权清单取值。 */
export function recentChanges(before: Summary[], rows: Summary[], history: Change[], time: string) {
  const old = new Map(before.map((item) => [item.id, item.detail]));
  const changed = rows.filter((item) => old.has(item.id) && old.get(item.id) !== item.detail);
  const keep = history.filter(
    ({ id }) => rows.some((item) => item.id === id) && !changed.some((item) => item.id === id),
  );
  if (!changed.length && keep.length === history.length) return history;
  return [...changed.map(({ id }) => ({ id, time })), ...keep].slice(0, 4);
}
