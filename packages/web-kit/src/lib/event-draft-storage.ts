const prefix = "jiaoji:create-event:v1:";
export const eventDraftKey = (owner: string) => prefix + owner;

/** 名单和导入回执只留在当前账号的标签页。长期草稿和其他功能的记录不受影响。 */
export function clearOtherEventRosters(owner?: string) {
  try {
    const keep = owner && eventDraftKey(owner);
    for (let index = sessionStorage.length - 1; index >= 0; index--) {
      const key = sessionStorage.key(index);
      if (key?.startsWith(prefix) && key !== keep) sessionStorage.removeItem(key);
    }
  } catch {
    // 浏览器可能禁止暂存，不能因此中断退出。
  }
}
