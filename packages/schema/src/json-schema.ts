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
import { EventKind } from "./common";
import { ActivityKind } from "./activity";
import { EntranceKind, EventTemplateId, PhaseGuide } from "./phase-guide";
import { Fact, SourceRef } from "./fact";
import { ChecklistState } from "./flow";
import { EventContext, EventProfile, LensConfig } from "./lens";
import { ALL_TOOLS, extensionReadTools } from "./mcp/index";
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

// 归档契约描述可安装的代号。运行时 MCP 仍用上面的精确目录，写入只接收已登记项。
const catalogKeys = new Set<object>([
  ActivityKind,
  EventKind,
  EventTemplateId,
  EntranceKind,
  PhaseGuide.shape.button.shape.target,
]);

function portableSchema(schema: z.ZodType, io: "input" | "output" = "output"): JsonSchema {
  return z.toJSONSchema(schema, {
    target: "draft-2020-12",
    io,
    unrepresentable: "any",
    reused: "inline",
    override({ zodSchema, jsonSchema }) {
      if (!catalogKeys.has(zodSchema)) return;
      delete jsonSchema.enum;
      jsonSchema.pattern = "^[a-z][a-z0-9_]{1,31}$";
    },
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
      item: def.item ? portableSchema(def.item, "input") : null,
      props: portableSchema(def.props, "input"),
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
      inputSchema: portableSchema(tool.input, "input"),
      outputSchema: portableSchema(tool.output, "output"),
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
    files[`${name}.schema.json`] = portableSchema(schema);
  }

  addBlockSchemas(files);
  addToolSchemas(files);
  for (const [topic, schema] of Object.entries(DOMAIN_EVENTS)) {
    files[`events/${topic}.schema.json`] = portableSchema(schema);
  }
  return { files };
}

/** 可选的只读工具与说明一起安装。归档内置工具，另由注册检查逐项核对当前安装。 */
export function archivedSchemas({ files }: ExportedSchemas) {
  const runtime = new Set(extensionReadTools.map((tool) => "mcp/" + tool.name + ".json"));
  return Object.fromEntries(Object.entries(files).filter(([file]) => !runtime.has(file)));
}
