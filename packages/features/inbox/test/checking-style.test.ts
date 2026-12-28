import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("账号核对立即隐藏列表、资料及内部元素，不改变布局或关闭正常状态的过渡", () => {
  const css = readFileSync(new URL("../src/details.css", import.meta.url), "utf8");
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g);
  const selectors = new Set<string>();
  for (const [, targets, declarations] of rules) {
    if (!targets.includes("[data-checking]")) continue;
    expect(declarations).toMatch(/visibility:\s*hidden\s*!important/);
    expect(declarations).toMatch(/transition-property:\s*none\s*!important/);
    expect(declarations).not.toMatch(/display:\s*none/);
    for (const target of targets.split(",")) {
      expect(target).toContain(".mail-list[data-checking]");
      selectors.add(target.trim());
    }
  }
  const list = ".mail-page .mail-list[data-checking]";
  for (const parent of [list, list + " ~ .jj-event-profile"]) {
    for (const element of [parent, parent + " *"]) {
      for (const suffix of ["", "::before", "::after"])
        expect(selectors.has(element + suffix)).toBe(true);
    }
  }
});
