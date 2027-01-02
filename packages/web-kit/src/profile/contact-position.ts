export type ContactPosition = { top: number };

function spaceNeeded(node: HTMLElement, body: HTMLElement, spacer: HTMLElement, top: number) {
  if (top <= 0) return 0;
  const end =
    spacer.getBoundingClientRect().top - node.getBoundingClientRect().top + node.scrollTop;
  if (node === body) return Math.ceil(top + node.clientHeight - end);
  // 公开页的底栏也在滚动区内。短页的弹性留白可吸收部分高度，不能只比较两次 scrollHeight。
  if (!spacer.style.height && node.scrollHeight - node.clientHeight >= top) return 0;
  const bar = body.nextElementSibling?.getBoundingClientRect().height ?? 0;
  const padding = parseFloat(getComputedStyle(node).paddingBottom) || 0;
  return Math.ceil(top + node.clientHeight - end - bar - padding);
}

// 在纸面尚未量出完整高度或同意后底栏缩短时，先补足底部空间。内容到达或读者向上滚动后即收回。
export function keepContactPosition(
  node: HTMLElement,
  spacer: HTMLElement,
  position: ContactPosition,
  body: HTMLElement = node,
) {
  function fit() {
    const missing = spaceNeeded(node, body, spacer, position.top);
    spacer.style.height = missing > 0 ? missing + "px" : "";
    node.scrollTop = position.top;
  }
  function remember() {
    const top = node.scrollTop;
    // 内容缩短时，浏览器可能先把位置夹到文末。两种高度是整数，滚动位置仍可能带小数。
    const end = node.scrollHeight - node.clientHeight;
    if (position.top > end + 1 && Math.abs(top - end) <= 1) return fit();
    position.top = top;
    if (spacer.style.height) fit();
  }
  fit();
  const observer = new ResizeObserver(fit);
  observer.observe(node);
  for (const child of body.children) if (child !== spacer) observer.observe(child);
  if (body !== node) {
    if (body.previousElementSibling) observer.observe(body.previousElementSibling);
    if (body.nextElementSibling) observer.observe(body.nextElementSibling);
  }
  node.addEventListener("scroll", remember);
  return () => {
    observer.disconnect();
    node.removeEventListener("scroll", remember);
  };
}
