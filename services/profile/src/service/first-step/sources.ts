import { AppError } from "@jiaoji/server";
import type { ProfileFirstStep } from "@jiaoji/schema";
import type { ProfileRuntime } from "../runtime";

type Item = ProfileFirstStep["materials"][number];

export async function listSources(runtime: ProfileRuntime, userId: string) {
  try {
    const found = await runtime.materials.digest({ user_id: userId });
    const materials: Item[] = [];
    for (const { kind, id, title, status } of found.items) {
      if ((kind === "file" || kind === "link") && status !== "withdrawn")
        materials.push({ id, kind, title, status });
    }
    return { materials, materials_unavailable: false };
  } catch {
    return { materials: [], materials_unavailable: true };
  }
}

export async function checkSources(runtime: ProfileRuntime, userId: string, ids?: string[]) {
  if (!ids?.length) return;
  const found = await listSources(runtime, userId);
  if (found.materials_unavailable)
    throw new AppError("unavailable", "暂时无法核对资料，请稍后重试，或先选择手填");
  const ready = new Set(
    found.materials.filter((item) => item.status === "ready").map((item) => item.id),
  );
  if (ids.some((id) => !ready.has(id)))
    throw new AppError("validation_failed", "请选择本人已处理完成的文件或链接");
}
