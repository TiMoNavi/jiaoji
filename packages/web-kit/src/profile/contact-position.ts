export type ContactPosition = { top: number };

// 在纸面尚未量出完整高度或同意后底栏缩短时，先补足底部空间。内容到达或读者向上滚动后即收回。
export function keepContactPosition(
  node: HTMLElement,
  spacer: HTMLElement,
  position: ContactPosition,
) {
  function fit() {
    const end =
      spacer.getBoundingClientRect().top - node.getBoundingClientRect().top + node.scrollTop;
    const missing = position.top > 0 ? Math.ceil(position.top + node.clientHeight - end) : 0;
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
  for (const child of node.children) if (child !== spacer) observer.observe(child);
  node.addEventListener("scroll", remember);
  return () => {
    observer.disconnect();
    node.removeEventListener("scroll", remember);
  };
}
