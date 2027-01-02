type Result = "已复制" | "请重新打开" | "请长按复制";

/** 在需要用户手势的手机浏览器先登记复制动作，内容只有复核通过后才交给剪贴板。 */
export async function copyChannel(
  value: string,
  verify: () => Promise<boolean>,
  active: () => boolean,
): Promise<Result> {
  const allowed = verify().catch(() => false);
  const clipboard = navigator.clipboard;
  if (typeof ClipboardItem === "function" && clipboard?.write) {
    const content = allowed.then((ok) => {
      if (!ok || !active()) throw new Error("授权已变化");
      return new Blob([value], { type: "text/plain" });
    });
    try {
      const item = new ClipboardItem({ "text/plain": content });
      await Promise.all([content, clipboard.write([item])]);
      return "已复制";
    } catch {
      const [check] = await Promise.allSettled([content]);
      return check.status === "rejected" ? "请重新打开" : "请长按复制";
    }
  }
  if (!(await allowed) || !active()) return "请重新打开";
  try {
    await clipboard.writeText(value);
    return "已复制";
  } catch {
    return "请长按复制";
  }
}
