import { z } from "zod";
import { eq, ne, or } from "drizzle-orm";
import { materials } from "../db";
import type { MaterialOwner, Row } from "./types";
import { AgeBand, AiUse, MaterialSummary } from "@jiaoji/schema";
import { canSee, usableFor } from "@jiaoji/policy";

export const cacheTime = 24 * 60 * 60 * 1000;

export const locator = z.record(z.string(), z.unknown());

export const photoMeta = z.object({ blocks: z.array(z.string()).max(3), focus: z.string() });

export const uuidPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

// 文件签发直传表单时就有 uploaded 记录，传输中断时甚至没有对象。
// 等工作进程确认接手后再让 AI 看见文件。链接提交时已经有可用的 URL。
export const submittedForAI = or(ne(materials.status, "uploaded"), eq(materials.kind, "link"));

export function canRead(row: Row, owner: MaterialOwner, ai: boolean) {
  if (row.userId !== owner.userId || row.status === "withdrawn") return false;
  const ownerAgeBand = AgeBand.parse(owner.ageBand ?? "unknown");
  const policy = {
    audience: row.audience,
    aiUse: z.array(AiUse).parse(row.aiUse),
    eventId: null,
    status: "confirmed" as const,
  };
  return (
    canSee({ kind: "owner", userId: owner.userId }, { ownerAgeBand, sharedEvent: false }, policy) &&
    (!ai || usableFor("build", policy, { ownerAgeBand, matchConsent: false }))
  );
}

export function summarize(row: Row) {
  return MaterialSummary.parse({
    id: row.id,
    kind: row.kind,
    status: row.status,
    title: row.title,
    mime: row.mime ?? undefined,
    url: row.url ?? undefined,
    platform: row.platform ?? undefined,
    verification: row.verification ?? undefined,
    created_at: row.createdAt.toISOString(),
    error: row.status === "failed" ? "暂时无法处理该材料" : undefined,
  });
}
