import { eq } from "drizzle-orm";
import type { SourceRef } from "@jiaoji/schema";
import { builderSessions, type FirstStepRecord } from "../../db";
import { materialTexts } from "../materials";
import type { ProfileRuntime } from "../runtime";
import { OpError } from "../types";

type Evidence = { kind: string; url?: string; text: string };

/** 只加载本人此次选择的现成文字。空选择代表跳过，不自动改读曾经上传过的材料。 */
export async function materialEvidence(
  runtime: ProfileRuntime,
  userId: string,
  wanted: Set<string>,
) {
  const sources = new Map<string, Evidence>();
  if (!wanted.size) return sources;
  const [session] = await runtime.db
    .select({ step: builderSessions.firstStep })
    .from(builderSessions)
    .where(eq(builderSessions.userId, userId));
  const selected = session?.step?.materialIds;
  const ids = [...wanted].filter((id) => !selected || selected.includes(id));
  if (!ids.length) return sources;
  const { items } = await runtime.materials.digest({ user_id: userId });
  const ready = items.filter(
    (item) =>
      ids.includes(item.id) && item.status === "ready" && ["file", "link"].includes(item.kind),
  );
  const texts = await materialTexts(
    runtime,
    userId,
    ready.map((m) => m.id),
  );
  for (const { id, kind, url } of ready) {
    const text = texts.get(id);
    if (text?.trim()) sources.set(id, { kind, url, text });
  }
  return sources;
}

/** 进入事务后按最新选择复验，防止导入期间本人取消勾选。 */
export function materialSource(sources: Map<string, Evidence>, step: FirstStepRecord | null) {
  return (src?: SourceRef): string => {
    const id = src?.kind === "file" || src?.kind === "link" ? src.materialId : undefined;
    const item = id ? sources.get(id) : undefined;
    if (
      !id ||
      !item ||
      !src ||
      item.kind !== src.kind ||
      (step && !step.materialIds.includes(id)) ||
      (src.kind === "link" && src.url !== item.url)
    ) {
      throw new OpError(
        "validation_failed",
        "请核对本人选中的文件或链接的 materialId、来源类型和原地址，处理完成后再试。",
      );
    }
    return item.text;
  };
}
