/**
 * 画布同步：AI 写入（SSE canvas.patch）和用户编辑（PATCH /api/drafts/{id}）用同一套操作。
 * 见 docs/design/05-frontend.md 第 3 节。
 */
import { z } from "zod";
import { Fact } from "./fact";
import { BlockId, FactId } from "./ids";
import type { ProfileData, Layout } from "./profile-data";
import { LayoutNode } from "./profile-data";
import { TemplateId } from "./common";

/** 主题的局部修改（不带默认值，避免未给出的字段被重置） */
export const ThemePatch = z
  .object({
    name: z.enum(["default", "doc"]).optional(),
    accent: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
    cover: z.enum(["grid", "gradient", "photo"]).optional(),
  })
  .meta({ id: "ThemePatch" });

export const CanvasOp = z
  .discriminatedUnion("op", [
    z.object({ op: z.literal("fact.upsert"), fact: Fact }),
    z.object({ op: z.literal("fact.remove"), fact_id: FactId }),
    z.object({
      op: z.literal("block.upsert"),
      node: LayoutNode,
      index: z.int().nonnegative().optional(),
    }),
    z.object({ op: z.literal("block.remove"), block_id: BlockId }),
    z.object({ op: z.literal("block.move"), block_id: BlockId, index: z.int().nonnegative() }),
    z.object({
      op: z.literal("layout.set"),
      template: TemplateId.optional(),
      theme: ThemePatch.optional(),
    }),
  ])
  .meta({ id: "CanvasOp", description: "画像画布的一个修改操作" });
export type CanvasOp = z.infer<typeof CanvasOp>;
export type CanvasOpInput = z.input<typeof CanvasOp>;

/** 改动是谁发起的 */
export const ChangeSource = z.enum(["ai", "user", "system"]).meta({ id: "ChangeSource" });

/** PATCH /api/drafts/{id} 的请求体 */
export const DraftPatchRequest = z
  .object({
    base_version: z.int().nonnegative(),
    ops: z.array(CanvasOp).min(1).max(50),
  })
  .meta({ id: "DraftPatchRequest" });
export type DraftPatchRequest = z.infer<typeof DraftPatchRequest>;

/** PATCH 成功的响应；版本落后时返回 409 version_conflict（见 api.ts） */
export const DraftPatchResponse = z
  .object({
    draft_version: z.int().nonnegative(),
    applied: z.int().nonnegative(),
  })
  .meta({ id: "DraftPatchResponse" });
export type DraftPatchResponse = z.infer<typeof DraftPatchResponse>;

type BlockChange = Extract<CanvasOp, { op: "block.upsert" | "block.remove" | "block.move" }>;

function applyBlockChange(blocks: LayoutNode[], op: BlockChange) {
  switch (op.op) {
    case "block.upsert": {
      const index = blocks.findIndex((b) => b.id === op.node.id);
      if (index >= 0) blocks.splice(index, 1);
      const at = op.index ?? (index >= 0 ? index : blocks.length);
      blocks.splice(Math.min(at, blocks.length), 0, op.node);
      break;
    }
    case "block.remove":
      blocks = blocks.filter((b) => b.id !== op.block_id);
      break;
    case "block.move": {
      const index = blocks.findIndex((b) => b.id === op.block_id);
      if (index < 0) break;
      const [node] = blocks.splice(index, 1);
      blocks.splice(Math.min(op.index, blocks.length), 0, node!);
      break;
    }
  }
  return blocks;
}

function applyLayoutChange(layout: Layout, op: Extract<CanvasOp, { op: "layout.set" }>) {
  return {
    ...layout,
    ...(op.template ? { template: op.template } : {}),
    ...(op.theme
      ? {
          theme: {
            ...layout.theme,
            ...Object.fromEntries(Object.entries(op.theme).filter(([, v]) => v !== undefined)),
          },
        }
      : {}),
  };
}

/**
 * 把画布操作应用到 profileData，返回新对象（不修改入参）。
 * 前端应用 canvas.patch、服务端处理 PATCH、模拟 API 都用这一份实现，保证语义一致。
 * 不做权限和 schema 校验：调用方在应用前后自行校验（ProfileData.safeParse）。
 */
export function applyCanvasOps<P extends ProfileData>(profile: P, ops: readonly CanvasOp[]): P {
  let facts = [...profile.facts];
  let blocks = [...profile.layout.blocks];
  let layout = { ...profile.layout };
  for (const op of ops) {
    switch (op.op) {
      case "fact.upsert": {
        const index = facts.findIndex((fact) => fact.id === op.fact.id);
        if (index >= 0) facts[index] = op.fact;
        else facts.push(op.fact);
        break;
      }
      case "fact.remove":
        facts = facts.filter((fact) => fact.id !== op.fact_id);
        blocks = blocks.map((block) =>
          block.factIds.includes(op.fact_id)
            ? { ...block, factIds: block.factIds.filter((id) => id !== op.fact_id) }
            : block,
        );
        break;
      case "block.upsert":
      case "block.remove":
      case "block.move":
        blocks = applyBlockChange(blocks, op);
        break;
      case "layout.set":
        layout = applyLayoutChange(layout, op);
        break;
    }
  }
  return { ...profile, facts, layout: { ...layout, blocks } };
}
