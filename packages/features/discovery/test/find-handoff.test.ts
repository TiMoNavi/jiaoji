import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { consumeFind, prepareFind } from "../src/find-handoff";

const event = randomUUID(),
  user = randomUUID();
const fallback = "/discover?event=" + event + "&via=discover";
const team =
  "/discover?event=" +
  event +
  "&via=team&activity=" +
  randomUUID() +
  "&team=" +
  randomUUID() +
  "&gap=2";
let memory = new Map<string, string>();
beforeEach(() => {
  memory = new Map();
  vi.stubGlobal("sessionStorage", {
    setItem: (key: string, value: string) => memory.set(key, value),
    getItem: (key: string) => memory.get(key) ?? null,
    removeItem: (key: string) => memory.delete(key),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
function ticket(path: string) {
  const params = new URL(path, "https://event.jiaoji.test").searchParams;
  expect(params.get("event")).toBe(event);
  expect(params.get("via")).toBe("discover");
  return params.get("transfer");
}
it("从刷卡带入的一句话只读一次，联系方式、原句和目标地址都不进网址", () => {
  const path = prepareFind(event, user, "  找会修水泵的人 me@example.invalid ", team);
  expect(path).not.toContain(user);
  expect(decodeURIComponent(path)).not.toMatch(/水泵|example|team|gap/);
  expect(JSON.stringify([...memory])).not.toContain("me@example.invalid");
  const id = ticket(path);
  expect(consumeFind(event, user, id)).toEqual({
    back: team,
    question: "找会修水泵的人 ［邮箱已隐藏］",
  });
  expect(memory.size).toBe(0);
  expect(consumeFind(event, user, id)).toBeNull();
});
it("换场、换人、链接过期或重开更晚的入口都不能串用", () => {
  vi.useFakeTimers();
  const issue = () => ticket(prepareFind(event, user, "见面聊聊"));
  expect(consumeFind(randomUUID(), user, issue())).toBeNull();
  expect(consumeFind(event, randomUUID(), issue())).toBeNull();
  const expired = issue();
  vi.advanceTimersByTime(120001);
  expect(consumeFind(event, user, expired)).toBeNull();
  const old = issue();
  const current = issue();
  expect(consumeFind(event, user, old)).toBeNull();
  expect(consumeFind(event, user, current)?.question).toBe("见面聊聊");
});
it("保留筛选和队伍上下文，忽略外链、跨场和任意附带文本", () => {
  for (const untrusted of [
    "https://other.invalid" + team,
    team.replace(event, randomUUID()),
    "/find?event=" + event,
  ]) {
    const id = ticket(prepareFind(event, user, undefined, untrusted));
    expect(consumeFind(event, user, id)).toEqual({ back: fallback, question: "" });
  }
  const link = fallback + "&direction=interest";
  const id = ticket(prepareFind(event, user, "", link + "&unexpected=private"));
  expect(consumeFind(event, user, id)).toEqual({ back: link, question: "" });
});
it("浏览器禁用临时存储时不能悄悄丢问题，仍能直接进星球", () => {
  vi.stubGlobal("sessionStorage", undefined);
  expect(() => prepareFind(event, user, "想找伙伴")).toThrow(/星球/);
  expect(prepareFind(event, user)).toBe("/find?event=" + event + "&via=discover");
  expect(consumeFind(event, user, randomUUID())).toBeNull();
});
