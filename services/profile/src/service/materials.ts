import type { ProfileRuntime } from "./runtime";

export const materialTexts = async (runtime: ProfileRuntime, userId: string, ids: string[]) => {
  const { materials } = runtime;

  if (!ids.length) return new Map<string, string>();
  const { items } = await materials.texts({ user_id: userId, ids });
  return new Map(items.map((item) => [item.id, item.text]));
};

// 材料服务连不上时访谈照常进行，只是这一轮看不到资料
export const materialDigest = (runtime: ProfileRuntime, userId: string) => {
  const { materials } = runtime;
  return materials.digest({ user_id: userId }).then(
    (result) => result.items,
    (error: unknown) => {
      console.warn("材料服务不可用", error);
      return [];
    },
  );
};
