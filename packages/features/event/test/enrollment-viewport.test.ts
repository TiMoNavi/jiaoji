import { expect, it, vi } from "vitest";
import { followViewport } from "../src/enrollment/viewport";

function fixture() {
  const view = Object.assign(new EventTarget(), { offsetTop: 0, height: 844, scale: 1 });
  const styles = new Map<string, string>();
  const scrollIntoView = vi.fn();
  const host = {
    style: { setProperty: styles.set.bind(styles), removeProperty: styles.delete.bind(styles) },
    querySelector: () => ({ scrollIntoView }),
  };
  const stop = followViewport(host as unknown as HTMLElement, view as VisualViewport);
  return { view, styles, scrollIntoView, stop };
}

it("报名跟随软键盘上移和收起，只有高度变化时才滚到正在填的答案", () => {
  const { view, styles, scrollIntoView, stop } = fixture();
  expect(styles.get("--en-height")).toBe("844px");
  view.height = 352;
  view.dispatchEvent(new Event("resize"));
  view.offsetTop = 38;
  view.dispatchEvent(new Event("scroll"));
  expect(styles.get("--en-top")).toBe("38px");
  expect(styles.get("--en-height")).toBe("352px");
  expect(scrollIntoView).toHaveBeenCalledTimes(1);
  view.offsetTop = -5;
  view.height = 844;
  view.dispatchEvent(new Event("resize"));
  expect(styles.get("--en-top")).toBe("0px");
  expect(styles.get("--en-height")).toBe("844px");
  stop();
});

it("捏合缩放时不干预阅读，退出报名后清除视口样式和监听", () => {
  const { view, styles, scrollIntoView, stop } = fixture();
  view.scale = 2;
  view.dispatchEvent(new Event("resize"));
  expect(styles.size).toBe(0);
  expect(scrollIntoView).not.toHaveBeenCalled();
  view.scale = 1;
  view.dispatchEvent(new Event("scroll"));
  expect(styles.get("--en-height")).toBe("844px");
  stop();
  view.dispatchEvent(new Event("resize"));
  view.dispatchEvent(new Event("scroll"));
  expect(styles.size).toBe(0);
  expect(scrollIntoView).not.toHaveBeenCalled();
});
