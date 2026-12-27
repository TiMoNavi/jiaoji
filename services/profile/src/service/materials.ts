import type { ProfileRuntime } from "./runtime";

export const materialTexts = async (runtime: ProfileRuntime, userId: string, ids: string[]) => {
  const { materials } = runtime;

  if (!ids.length) return new Map<string, string>();
  const { items } = await materials.texts({ user_id: userId, ids });
  return new Map(items.map((item) => [item.id, item.text]));
};

// 材料服务连不上时访谈照常进行，只是这一轮看不到资料
export async function materialDigest(runtime: ProfileRuntime, userId: string, selected?: string[]) {
  if (selected?.length === 0) return [];
  try {
    const { items } = await runtime.materials.digest({ user_id: userId });
    return items.filter(
      (item) =>
        (item.kind === "file" || item.kind === "link") &&
        item.status !== "withdrawn" &&
        (!selected || selected.includes(item.id)),
    );
  } catch {
    console.warn("本轮暂时无法核对材料，仍可手动填写");
    return [];
  }
}
