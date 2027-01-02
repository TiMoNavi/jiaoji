import type { Db } from "@jiaoji/db";
import { eq } from "drizzle-orm";
import { builderSessions } from "../db";
import type { ProfileRuntime } from "./runtime";

/** 未做第一步、跳过和取消勾选均不允许访谈调用旧材料。 */
export async function interviewSelection(db: Pick<Db, "select">, userId: string) {
  const [session] = await db
    .select({ step: builderSessions.firstStep })
    .from(builderSessions)
    .where(eq(builderSessions.userId, userId));
  return { material_ids: session?.step?.materialIds ?? [] };
}

export const materialTexts = async (runtime: ProfileRuntime, userId: string, ids: string[]) => {
  const { materials } = runtime;

  if (!ids.length) return new Map<string, string>();
  const { items } = await materials.texts({ user_id: userId, ids });
  return new Map(items.map((item) => [item.id, item.text]));
};

// 材料服务连不上时访谈照常进行，只是这一轮看不到资料
export async function materialDigest(
  runtime: ProfileRuntime,
  userId: string,
  selected: string[] = [],
) {
  if (selected.length === 0) return [];
  try {
    const { items } = await runtime.materials.digest({ user_id: userId });
    const { material_ids } = await interviewSelection(runtime.db, userId);
    return items.filter(
      (item) =>
        (item.kind === "file" || item.kind === "link") &&
        item.status !== "withdrawn" &&
        selected.includes(item.id) &&
        material_ids.includes(item.id),
    );
  } catch {
    console.warn("本轮暂时无法核对材料，仍可手动填写");
    return [];
  }
}

/** 资料库里撤回原件不会修改画像的勾选记录；访谈另查当前处理和授权状态。 */
export async function currentMaterials(runtime: ProfileRuntime, userId: string) {
  const { material_ids } = await interviewSelection(runtime.db, userId);
  const found = await materialDigest(runtime, userId, material_ids);
  return found.filter((item) => item.status === "ready");
}

export async function activeMaterialIds(runtime: ProfileRuntime, userId: string) {
  return (await currentMaterials(runtime, userId)).map((item) => item.id);
}
