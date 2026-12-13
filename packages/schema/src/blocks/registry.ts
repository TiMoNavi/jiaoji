/**
 * 积木注册表。新增积木的流程见 06 第 6 节：在这里注册 schema（改契约，记 CHANGELOG），
 * 渲染和编辑器在 packages/blocks 中按同一个 type 实现。
 */
import type { z } from "zod";
import type { BlockDefinition, FieldRole } from "./define";
import { collectFieldRoles } from "./define";
import { P1_BLOCKS } from "./p1";
import { P2_BLOCKS } from "./p2";
import { P3_BLOCKS } from "./p3";

export type AnyBlockDefinition = BlockDefinition<z.ZodType | null, z.ZodType>;

const registry = new Map<string, AnyBlockDefinition>();

export function registerBlock(def: AnyBlockDefinition): void {
  if (!/^[a-z][a-z0-9_]{1,30}$/.test(def.type)) {
    throw new Error(`积木类型名不合法：${def.type}`);
  }
  if (registry.has(def.type)) throw new Error(`积木类型重复注册：${def.type}`);
  if ((def.cardinality === "none") !== (def.item === null)) {
    throw new Error(`积木 ${def.type}：cardinality 为 none 时 item 必须为 null，反之亦然`);
  }
  registry.set(def.type, def);
}

for (const def of P1_BLOCKS) registerBlock(def as AnyBlockDefinition);
for (const def of P2_BLOCKS) registerBlock(def as AnyBlockDefinition);
for (const def of P3_BLOCKS) registerBlock(def as AnyBlockDefinition);

export function getBlock(type: string): AnyBlockDefinition | undefined {
  return registry.get(type);
}

export function listBlocks(): AnyBlockDefinition[] {
  return [...registry.values()];
}

export const BLOCK_TYPES = [...P1_BLOCKS, ...P2_BLOCKS, ...P3_BLOCKS].map((b) => b.type);
export type P1BlockType = (typeof P1_BLOCKS)[number]["type"];

/** 校验一条事实的 data 是否符合积木的 item schema */
export function parseFactData(
  blockType: string,
  data: unknown,
): { success: true; data: Record<string, unknown> } | { success: false; error: string } {
  const def = registry.get(blockType);
  if (!def) return { success: false, error: `未知的积木类型：${blockType}` };
  if (!def.item) return { success: false, error: `积木 ${blockType} 不挂事实` };
  const r = def.item.safeParse(data);
  if (!r.success) return { success: false, error: r.error.message };
  return { success: true, data: r.data as Record<string, unknown> };
}

/** 积木 item 中各字段的语义角色；匹配卡编译器只用这个，不认积木类型 */
export function blockFieldRoles(blockType: string): FieldRole[] {
  const def = registry.get(blockType);
  if (!def?.item) return [];
  return collectFieldRoles(def.item);
}
