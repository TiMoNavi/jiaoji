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

function measureOverflow(nodes) {
  function dimensions(node) {
    const { left, right } = node.getBoundingClientRect();
    return {
      name: node.getAttribute("class") || node.localName,
      left: Math.round(left),
      right: Math.round(right),
      width: node.clientWidth,
      scroll: node.scrollWidth,
      margin: parseFloat(getComputedStyle(node).marginLeft),
    };
  }
  return nodes
    .filter((node) => node.clientWidth && node.scrollWidth > node.clientWidth + 1)
    .map((node) => {
      const frame = node.getBoundingClientRect();
      const descendants = [...node.querySelectorAll("*")];
      const exceeds = (child) => {
        if (child.closest("dialog") !== node.closest("dialog")) return false;
        const { left, right, width } = child.getBoundingClientRect();
        return width && (left < frame.left - 1 || right > frame.right + 1);
      };
      return {
        viewport: innerWidth,
        parent: dimensions(node.parentElement),
        area: dimensions(node),
        outside: descendants.filter(exceeds).slice(0, 12).map(dimensions),
        dialogs: [...document.querySelectorAll("dialog[open]")].map(dimensions),
      };
    });
}

// 手机首页的横幅用负边距铺满内容栏。只允许它单独占用两边内边距，所有内容仍须放得下。
function fitsHeader({ parent, area, outside, viewport }) {
  if (area.name !== "console-home" || parent.name !== "console-body" || outside.length !== 1)
    return false;
  const [hero] = outside;
  return (
    hero.name === "console-hero" &&
    hero.margin < 0 &&
    parent.left >= 0 &&
    parent.right <= viewport &&
    parent.scroll <= parent.width + 1 &&
    hero.left === parent.left &&
    hero.right === parent.right &&
    hero.scroll <= hero.width + 1 &&
    Math.abs(area.left + hero.margin - hero.left) <= 1 &&
    Math.abs(area.right - hero.margin - hero.right) <= 1 &&
    Math.abs(area.scroll - (hero.right - area.left)) <= 1
  );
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
    const measured = await page
      .locator(
        ".console-body,.console-home,.org-availability,.timeline-list,.org-report,.org-timeline," +
          ".ap-share-code,.console-sheet[open],.ce-invitation-dialog[open],.ce-invitation-page," +
          ".ev-poster-dialog[open]",
      )
      .evaluateAll(measureOverflow);
    const overflow = measured.filter((item) => !fitsHeader(item));
    if (overflow.length) console.error("主办台尺寸", name, JSON.stringify(overflow));
    assert.deepEqual(overflow, [], name + " 内容超宽");
    await checkLabels(page);
    images.push(await shot(page, folder, "management-" + name));
  };
}
