import { afterEach, expect, it, vi } from "vitest";
import { people } from "@jiaoji/web-kit/lib/people";
import { listenForNavigation } from "../components/presentation-input";
import { rooms } from "../components/sections/community/demo";

afterEach(() => vi.unstubAllGlobals());

it("首页讨论只由虚构同场人物发言，演示不冒充模型对话", () => {
  for (const room of rooms) {
    expect(room).not.toHaveProperty("reply");
    expect(room.members).toContain("演示");
    expect(room.messages.length).toBeGreaterThan(2);
    for (const message of room.messages) {
      expect(message).not.toHaveProperty("ai");
      expect(message.text).not.toContain("@AI");
      expect(people).toContainEqual(
        expect.objectContaining({ name: message.name, role: message.role }),
      );
    }
  }
});

it("跳到正文后键盘焦点进入同场伙伴，避免停在隐藏跳过链接上", () => {
  const link = {
    hash: "#people",
    matches: (selector: string) => selector === ".skip-link",
    closest: () => null,
  };
  const root = Object.assign(new EventTarget(), { closest: () => link });
  vi.stubGlobal("document", root);
  const target = Object.assign(new EventTarget() as HTMLDivElement, {
    focus: vi.fn(),
    scrollTo: vi.fn(),
  });
  const activeRef = { current: 0 };
  const stop = listenForNavigation(null, {
    activeRef,
    panels: { current: [null, target] },
    lockedUntil: { current: 0 },
    goTo: (next, _, align, focus) => {
      expect(align).toBe("start");
      expect(focus).toBe(true);
      activeRef.current = next;
    },
  });
  try {
    const click = Object.assign(new Event("click", { cancelable: true }), { button: 0 });
    root.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(activeRef.current).toBe(1);
    expect(target.focus).not.toHaveBeenCalled();
    root.dispatchEvent(Object.assign(new Event("click", { cancelable: true }), { button: 0 }));
    expect(target.focus).toHaveBeenCalledWith({ preventScroll: true });
  } finally {
    stop();
  }
});
