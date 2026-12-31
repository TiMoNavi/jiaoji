import assert from "node:assert/strict";
import { shot } from "./capture.mjs";

async function checkLabels(page) {
  const labels =
    ".ap-share-code span, .console-tabs a, .console-sheet .host-primary," +
    ":is(#event-invite, #event-report, #event-actions) button";
  const wrapped = await page.locator(labels).evaluateAll(async (nodes) => {
    await document.fonts.ready;
    return nodes.flatMap((node) => {
      const range = document.createRange();
      // 手机栏的图标排在文字上方，只测标签本身的行高。
      const label = Array.from(node.childNodes).find(
        (child) => child.nodeType === Node.TEXT_NODE && child.textContent.trim(),
      );
      range.selectNodeContents(label ?? node);
      const tall =
        range.getBoundingClientRect().height > parseFloat(getComputedStyle(node).fontSize) * 1.65;
      const clipped = node.clientWidth && node.scrollWidth > node.clientWidth + 1;
      return tall || clipped ? [node.textContent] : [];
    });
  });
  assert.deepEqual(wrapped, [], "邀请码或操作标签换行、截断");
}

export function photographer(page, images, folder) {
  return async (name, selector, block = "start") => {
    if (selector) {
      const area = page.locator(selector);
      await area.waitFor();
      await area.evaluate((node, position) => {
        node.scrollIntoView({ block: position, behavior: "instant" });
      }, block);
    }
    const overflow = await page
      .locator(
        ".console-home,.org-availability,.timeline-list,.org-report,.org-timeline,.ap-share-code",
      )
      .evaluateAll((nodes) =>
        nodes
          .filter((node) => node.clientWidth && node.scrollWidth > node.clientWidth + 1)
          .map((node) => node.className),
      );
    assert.deepEqual(overflow, [], name + " 内容超宽");
    await checkLabels(page);
    images.push(await shot(page, folder, "management-" + name));
  };
}
