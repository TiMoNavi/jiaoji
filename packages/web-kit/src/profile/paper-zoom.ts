type Point = { x: number; y: number };
type Gesture = Point & { distance: number };
type View = { viewport: HTMLElement; canvas: HTMLElement };
type Anchor = Point & { width: number };

function scrollParent(viewport: HTMLElement) {
  for (let node: HTMLElement | null = viewport; node; node = node.parentElement) {
    if (
      /^(auto|scroll)$/.test(getComputedStyle(node).overflowY) &&
      node.scrollHeight > node.clientHeight + 1
    )
      return node;
  }
  return document.scrollingElement ?? document.documentElement;
}

// 纸面可左右滚动后，目录的 sticky 会改为相对纸面定位。补上外层已经纵向滚过的距离。
export function followRail(toolbar: HTMLElement) {
  const viewport = toolbar.closest<HTMLElement>(".profile-document");
  const rail = viewport?.querySelector<HTMLElement>(".rail");
  if (!viewport || !rail) return;
  const area = scrollParent(viewport);
  const target = area === document.scrollingElement ? window : area;
  const update = () => {
    if (!rail.clientWidth) return;
    const top = target === window ? 0 : area.getBoundingClientRect().top;
    const offset = Math.max(0, top - viewport.getBoundingClientRect().top);
    rail.style.setProperty("--paper-scroll", offset + "px");
  };
  update();
  target.addEventListener("scroll", update, { passive: true });
  return () => {
    target.removeEventListener("scroll", update);
    rail.style.removeProperty("--paper-scroll");
  };
}

function anchor(canvas: HTMLElement, point: Point): Anchor {
  const { left, top, width } = canvas.getBoundingClientRect();
  return { x: (point.x - left) / width, y: (point.y - top) / width, width };
}

// 正文仍按原尺寸断行。只改变画布的显示大小，父层按缩放后的占地裁掉未缩放的空白。
function layout({ viewport, canvas }: View, requested: number) {
  const available = viewport.clientWidth;
  if (!available) return;
  viewport.dataset.fitted = "";
  const width = canvas.offsetWidth;
  if (!width) return;
  const fit = Math.min(width, available);
  const shown = Math.max(fit, Math.min(requested, width * 3));
  const scale = shown / width;
  viewport.toggleAttribute("data-zoomed", shown > fit);
  viewport.style.setProperty("--paper-scale", String(scale));
  viewport.style.setProperty("--paper-shown", shown + "px");
  viewport.style.setProperty(
    "--paper-height",
    Math.ceil(parseFloat(getComputedStyle(canvas).height) * scale) + "px",
  );
}

function zoom(view: View, start: Anchor, point: Point, width: number) {
  const { viewport, canvas } = view;
  layout(view, width);
  const rect = canvas.getBoundingClientRect();
  viewport.scrollLeft += rect.left + start.x * rect.width - point.x;
  const area = scrollParent(viewport);
  area.scrollTop += rect.top + start.y * rect.width - point.y;
}

function gesture(touches: TouchList): Gesture {
  const [first, second] = touches;
  return {
    x: (first.clientX + second.clientX) / 2,
    y: (first.clientY + second.clientY) / 2,
    distance: Math.max(
      1,
      Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY),
    ),
  };
}

// 极简画像把署名放在正文上方作为封面，仍属于同一张纸。
const signatureCover = '.amber[data-brief="signature"]:not(:has(.paper-contents)) .signature';

function onPaper(canvas: HTMLElement, target: Element) {
  return canvas.contains(target) || !!target.closest(signatureCover);
}

function bindPinch(
  { viewport, canvas }: View,
  change: (start: Anchor, point: Point, width: number) => void,
  signal: AbortSignal,
) {
  let pinch: { start: Anchor; distance: number } | undefined;
  function begin(event: TouchEvent) {
    if (
      event.touches.length !== 2 ||
      ![...event.touches].every((touch) => onPaper(canvas, touch.target as Element))
    )
      return;
    if (!event.cancelable) return;
    event.preventDefault();
    const point = gesture(event.touches);
    pinch = { start: anchor(canvas, point), distance: point.distance };
  }
  function move(event: TouchEvent) {
    if (!pinch || event.touches.length !== 2) return;
    if (!event.cancelable) return;
    event.preventDefault();
    const point = gesture(event.touches);
    change(pinch.start, point, (pinch.start.width * point.distance) / pinch.distance);
  }
  function end() {
    pinch = undefined;
  }
  viewport.addEventListener("touchstart", begin, { signal, passive: false });
  viewport.addEventListener("touchmove", move, { signal, passive: false });
  viewport.addEventListener("touchend", end, { signal });
  viewport.addEventListener("touchcancel", end, { signal });
}

function toggleAt({ viewport, canvas }: View, event: MouseEvent): Point | null {
  const target = event.target as Element;
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
    return null;
  if (target.closest(".paper-zoom")) {
    const rect = viewport.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: Math.max(0, canvas.getBoundingClientRect().top) };
  }
  if (!onPaper(canvas, target)) return null;
  // 模板用整块署名作跳转链接。键盘仍可回车跳转，点按封面则放大，独立的“跳到正文”照常工作。
  if (target.closest(signatureCover) && event.detail) event.preventDefault();
  else if (target.closest("a,button,summary,input,select,textarea,[role=button]")) return null;
  if (window.getSelection()?.isCollapsed === false) return null;
  return { x: event.clientX, y: event.clientY };
}

// 画布高度可能随照片加载、访谈新增栏目而改变。只在影响缩放的尺寸变化时重算。
function observeSize({ viewport, canvas }: View, refresh: () => void) {
  let lastSize = "";
  const observer = new ResizeObserver(() => {
    const size = viewport.clientWidth + "/" + getComputedStyle(canvas).height;
    if (size === lastSize) return;
    lastSize = size;
    refresh();
  });
  observer.observe(viewport);
  observer.observe(canvas);
  return observer;
}

export function watchPaper(
  viewport: HTMLElement,
  canvas: HTMLElement,
  onChange?: (large: boolean) => void,
) {
  const view = { viewport, canvas };
  const controller = new AbortController();
  const { signal } = controller;
  let width = 0;
  function change(start: Anchor, point: Point, requested: number) {
    zoom(view, start, point, requested);
    width = viewport.hasAttribute("data-zoomed") ? requested : 0;
    onChange?.(width > 0);
  }
  function toggle(event: MouseEvent) {
    const point = toggleAt(view, event);
    if (!point) return;
    const saved = anchor(canvas, point);
    change(saved, point, width ? 0 : Math.max(canvas.offsetWidth, saved.width * 1.5));
  }
  layout(view, width);
  const observer = observeSize(view, () => {
    layout(view, width);
    if (!viewport.hasAttribute("data-zoomed") && width) {
      width = 0;
      onChange?.(false);
    }
  });
  if (!viewport.closest(".share-paper")) {
    viewport.addEventListener("click", toggle, { signal });
    bindPinch(view, change, signal);
  }
  return () => {
    observer.disconnect();
    controller.abort();
  };
}
