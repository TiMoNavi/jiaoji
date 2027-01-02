/**
 * 导出 JSON Schema，供 Skill 文档、LibreChat（MCP 工具参数）和非 TS 代码（parser）使用。
 * `pnpm schema:export` 把结果写到 packages/schema/generated/。
 */
import { z } from "zod";
import { listBlocks } from "./blocks/registry";
import { blockFieldRoles } from "./blocks/registry";
import { CanvasOp, DraftPatchRequest } from "./canvas";
import { ApiError } from "./api";
import { DOMAIN_EVENTS } from "./domain-events";
import { Fact, SourceRef } from "./fact";
import { ChecklistState } from "./flow";
import { EventContext, EventProfile, LensConfig } from "./lens";
import { ALL_TOOLS } from "./mcp/index";
import { UiDirective } from "./mcp/ui";
import { ProfileData } from "./profile-data";
import { SseEvent } from "./sse";

export type JsonSchema = Record<string, unknown>;

/** MCP 工具参数用 input 形态（带默认值的字段是可选的） */
export function toJsonSchema(schema: z.ZodType, io: "input" | "output" = "output"): JsonSchema {
  return z.toJSONSchema(schema, {
    target: "draft-2020-12",
    io,
    unrepresentable: "any",
    reused: "inline",
  }) as JsonSchema;
}

export interface ExportedSchemas {
  /** 文件名（相对 generated/）→ 内容 */
  files: Record<string, unknown>;
}

function addBlockSchemas(files: ExportedSchemas["files"]) {
  for (const def of listBlocks()) {
    files[`blocks/${def.type}.schema.json`] = {
      type: def.type,
      label: def.label,
      group: def.group,
      priority: def.priority,
      role: def.role,
      cardinality: def.cardinality,
      eventScoped: def.eventScoped ?? false,
      variants: def.variants,
      summary: def.summary,
      fieldRoles: blockFieldRoles(def.type),
      item: def.item ? toJsonSchema(def.item, "input") : null,
      props: toJsonSchema(def.props, "input"),
    };
  }
}

function addToolSchemas(files: ExportedSchemas["files"]) {
  for (const tool of ALL_TOOLS) {
    files[`mcp/${tool.name}.json`] = {
      name: tool.name,
      namespace: tool.namespace,
      status: tool.status,
      sideEffect: tool.sideEffect,
      description: tool.description,
      inputSchema: toJsonSchema(tool.input, "input"),
      outputSchema: toJsonSchema(tool.output, "output"),
    };
  }
}

export function exportAllJsonSchemas(): ExportedSchemas {
  const files: Record<string, unknown> = {};
  const core: Record<string, z.ZodType> = {
    "profile-data": ProfileData,
    fact: Fact,
    "source-ref": SourceRef,
    "lens-config": LensConfig,
    "event-profile": EventProfile,
    "event-context": EventContext,
    "canvas-op": CanvasOp,
    "draft-patch-request": DraftPatchRequest,
    "sse-event": SseEvent,
    "ui-directive": UiDirective,
    "checklist-state": ChecklistState,
    "api-error": ApiError,
  };
  for (const [name, schema] of Object.entries(core)) {
    files[`${name}.schema.json`] = toJsonSchema(schema);
  }

  addBlockSchemas(files);
  addToolSchemas(files);
  for (const [topic, schema] of Object.entries(DOMAIN_EVENTS)) {
    files[`events/${topic}.schema.json`] = toJsonSchema(schema);
  }
  return { files };
}
