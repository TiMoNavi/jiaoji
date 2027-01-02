import { expect, it, vi } from "vitest";
import { placeRows } from "../components/effects/wheel-motion";

function wheelRow(width: number) {
  const attributes = new Set<string>();
  return Object.assign(new EventTarget() as HTMLDivElement, {
    style: {},
    hasAttribute: (name: string) => attributes.has(name),
    toggleAttribute: (name: string, on: boolean) =>
      on ? attributes.add(name) : attributes.delete(name),
    querySelector: () => ({ getBoundingClientRect: () => ({ width }) }),
  });
}

it("跨过首尾时按环形位置聚焦，中央背景跟随文字宽度变化", () => {
  const setProperty = vi.fn();
  const element = Object.assign(new EventTarget() as HTMLDivElement, { style: { setProperty } });
  const rows = { current: Array.from({ length: 10 }, (_, index) => wheelRow(100 + index)) };
  placeRows(element, rows, -1, 10);
  expect(rows.current[9].hasAttribute("data-active")).toBe(true);
  expect(rows.current[9].style.opacity).toBe("1");
  expect(rows.current[4].style.opacity).toBe("0");
  expect(setProperty).toHaveBeenLastCalledWith("--ui-mw-fill-w", "137px");
  placeRows(element, rows, 9.4, 10);
  expect(setProperty).toHaveBeenCalledTimes(1);
  placeRows(element, rows, 10, 10);
  expect(rows.current[9].hasAttribute("data-active")).toBe(false);
  expect(rows.current[0].hasAttribute("data-active")).toBe(true);
  expect(setProperty).toHaveBeenLastCalledWith("--ui-mw-fill-w", "128px");
});
