import assert from "node:assert/strict";

export function structure(main) {
  const ratio = main.offsetWidth / main.getBoundingClientRect().width;
  const columns = [
    ...main.querySelectorAll(".bio-layout.has-portrait,.cloud-block,.shortcut-grid"),
  ].map((node) => {
    const items = [...node.children].map((el) => el.getBoundingClientRect());
    const horizontal = items.every(
      (item, i) =>
        !i ||
        (items[i - 1].right <= item.left + 1 &&
          items[i - 1].top < item.bottom &&
          item.top < items[i - 1].bottom),
    );
    return [node.className, items.length, horizontal];
  });
  const body = main.querySelectorAll(
    ".bio, .bio-text, .opening-copy p, .timeline-details li, .product-description, .interest-description, .current-work p, .bio-facts dd",
  );
  const minimum = Math.min(
    ...[...body].map((el) => parseFloat(getComputedStyle(el).fontSize) / ratio),
  );
  const content = main.querySelector(".section");
  const cover = main.querySelector(".cover-copy")?.getBoundingClientRect();
  const decoration = [...main.querySelectorAll(".cover-mesh")]
    .find((el) => el.checkVisibility())
    ?.getBoundingClientRect();
  const center = (rect) => rect.left + rect.width / 2;
  const orderedCover = !cover || (decoration && center(cover) < center(decoration));
  const sections = [...main.children].map((node) => node.id);
  return {
    canvas: main.offsetWidth,
    body: content?.offsetWidth,
    portrait: main.querySelector("#about .portrait")?.offsetWidth,
    minimum,
    columns,
    orderedCover,
    sections,
  };
}

export function checkWidth(sample, width) {
  assert.equal(sample.canvas, width < 600 ? 456 : 868);
  if (sample.canvas === 456) assert.equal(sample.portrait, 136, "手机左栏头像宽度不对");
  assert(Number.isFinite(sample.minimum), "缺少可测量的正文");
  const lower = { 320: 11, 390: 13, 1440: 16 }[width];
  if (lower)
    assert(sample.minimum >= lower - 0.001, width + " 宽正文只有 " + sample.minimum + "px");
  assert(sample.width <= width && sample.width > 0);
  assert(
    sample.lines.every((line) =>
      line.boxes.every(([x, , w]) => x >= -1 && x + w <= sample.canvas + 1),
    ),
    "文字超出纸面",
  );
}
