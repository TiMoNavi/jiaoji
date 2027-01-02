import { useEffect, useState } from "react";

// 仅记住当前账号看过操作提示，不保存画像、姓名或问句。
const seen = new Set<string>();
function read(key: string) {
  if (seen.has(key)) return true;
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}
function mark(key: string) {
  seen.add(key);
  try {
    window.localStorage.setItem(key, "1");
  } catch {
    /* 无法落盘时，本次访问仍只提示一次。 */
  }
}

export function useInvitation(reader: string | undefined, eligible: boolean) {
  const key = "jd-welcome-v1:" + (reader ?? "");
  const [coach, set] = useState(false);
  useEffect(() => {
    if (!reader || !eligible || read(key)) return;
    const id = window.setTimeout(() => {
      if (document.hidden || document.querySelector("dialog[open]")) return;
      mark(key);
      set(true);
    }, 900);
    return () => window.clearTimeout(id);
  }, [key, reader, eligible]);
  return {
    coach: eligible && coach,
    close: () => {
      if (reader) mark(key);
      set(false);
    },
  };
}
