/** 只让其他窗口知道要重读权限，浏览器存储里不留账号、关系或渠道内容。 */
export const contactChangeSignal = "jiaoji-contact-access";

export function notifyContactChange() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(contactChangeSignal, String(Date.now()));
  } catch {
    // 无痕模式可能禁用存储。打开的页面仍有前台轮询和切回时的复核。
  }
}
