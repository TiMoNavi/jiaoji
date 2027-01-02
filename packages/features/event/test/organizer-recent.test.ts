import { expect, it } from "vitest";
import { recentChanges } from "../src/manage/recent";

it("首屏不伪造动态，只记录最近四个有实际变化的栏目，重复更新置顶且不保存明细", () => {
  const start = ["members", "team", "board", "checkin", "contest"].map((id) => ({
    id,
    detail: "0",
  }));
  const next = start.map((item) => ({ ...item, detail: "1" }));
  expect(recentChanges([], start, [], "10:00")).toEqual([]);
  const changes = recentChanges(start, next, [], "10:01");
  expect(changes).toEqual(start.slice(0, 4).map(({ id }) => ({ id, time: "10:01" })));
  expect(recentChanges(next, [...next], changes, "10:02")).toBe(changes);
  const update = next.map((item) => (item.id === "team" ? { ...item, detail: "2" } : item));
  const latest = recentChanges(next, update, changes, "10:03");
  expect(latest).toEqual([{ id: "team", time: "10:03" }, changes[0], changes[2], changes[3]]);
  expect(recentChanges(update, [], latest, "10:04")).toEqual([]);
});
