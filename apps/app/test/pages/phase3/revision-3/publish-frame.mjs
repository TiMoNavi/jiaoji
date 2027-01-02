import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { shot } from "../capture.mjs";

// 外层先让完整发布面板入画。内层有独立滚动条，少量溢出优先让上下留白分担。
export function positionPanel(node) {
  const review = node.closest(".pp-summaries");
  if (!review) return false;
  const area = review.closest(".iv-scroll");
  const footer = review.closest(".iv-post");
  const box = footer.getBoundingClientRect();
  const available = area.clientHeight;
  const list = review.querySelector("ul");
  const last = list?.lastElementChild.contains(node);
  const end = last || box.height <= available - 8;
  const offset = end
    ? area.getBoundingClientRect().bottom - box.bottom - 8
    : area.getBoundingClientRect().top - box.top + 8;
  area.scrollBy({ top: -offset, behavior: "instant" });
  if (list) {
    const extra = list.scrollHeight - list.clientHeight;
    list.scrollTop = extra <= 20 ? Math.round(extra / 2) : last ? extra : 0;
  }
  return true;
}

// 有滚动区域截到文字时只取屏幕上完整的几项。保留原像素，不展开、隐藏或重排内容。
export function panelBounds(node) {
  const footer = node.closest(".iv-post");
  const box = footer.getBoundingClientRect();
  const area = node.closest(".iv-scroll").getBoundingClientRect();
  const list = footer.querySelector(".pp-summaries ul");
  const trigger = footer.querySelector(".iv-proceed").getBoundingClientRect();
  const first = list?.firstElementChild.querySelector("strong").getBoundingClientRect();
  const last = list?.lastElementChild.querySelector(".pp-original").getBoundingClientRect();
  const inner = list?.getBoundingClientRect();
  let top = box.top;
  let bottom = Math.min(box.bottom, area.bottom);
  if (list && (first.top < inner.top || top < area.top)) {
    const rows = [...list.children].map((item) => item.getBoundingClientRect());
    top = rows.find((row) => row.top >= Math.max(inner.top, area.top) - 1).top;
  }
  if (list && last.bottom > Math.min(inner.bottom, area.bottom)) {
    const rows = [...list.children].map((item) => item.getBoundingClientRect());
    bottom = rows.findLast((row) => row.bottom <= Math.min(inner.bottom, area.bottom) + 1).bottom;
  }
  if (trigger.bottom > area.bottom)
    bottom = Math.min(bottom, footer.querySelector(".pp-summaries").getBoundingClientRect().bottom);
  const x = Math.ceil(box.left);
  const y = Math.ceil(top);
  const clip = { x, y, width: Math.floor(box.right) - x, height: Math.floor(bottom) - y };
  return {
    clip,
    complete: top >= area.top - 1 && bottom <= area.bottom + 1,
    containsAction: trigger.top >= top && trigger.bottom <= bottom,
    containsHeading:
      footer.querySelector(".pp-summaries header").getBoundingClientRect().top >= top,
    containsFocus:
      node.getBoundingClientRect().top >= top && node.getBoundingClientRect().bottom <= bottom,
  };
}

export async function panelShot(page, folder, name, focus) {
  await shot(page, folder, name + "-viewport");
  const frame = await focus.evaluate(panelBounds);
  const last = name.endsWith("-last");
  assert(frame.complete && frame.containsFocus, "发布面板有文字超出可见范围");
  if (!last) assert(frame.containsHeading, "发布面板标题被截断");
  if (last || name.includes("-failed-")) assert(frame.containsAction, "发布按钮被截断");
  const { width } = page.viewportSize();
  const file = name + "-" + width + ".png";
  const png = await page.screenshot({ clip: frame.clip, animations: "disabled", caret: "initial" });
  assert.equal(png.readUInt32BE(16), frame.clip.width);
  assert.equal(png.readUInt32BE(20), frame.clip.height);
  await writeFile(join(folder, file), png);
  return { file, needsTail: !frame.containsAction };
}
