import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { initialOpening } from "../service/block-policy";
import { blockDefinition, CheckinConfig } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { activities } from "../db";
import { moduleOf, parse } from "../service/states";
import { wire } from "../service/store";
import type { Row, Transaction } from "../service/types";
import { copyLabel, copySettings } from "./configuration";

// 源场只读取设置列，不读取成员动作、现场状态或口令。
function sourceSettings(tx: Transaction, eventId: string) {
  const { id, kind, title, open, config, links } = activities;
  return tx
    .select({ id, kind, title, open, config, links })
    .from(activities)
    .where(eq(activities.eventId, eventId))
    .orderBy(asc(activities.createdAt), asc(id));
}

function redirect(
  row: Pick<Row, "kind" | "links" | "config">,
  replacements: Map<string, string>,
): Row["links"] {
  const { links } = row;
  if (row.kind === "checkin" && !links.sessions) {
    const old = CheckinConfig.safeParse(row.config);
    if (!old.success || old.data.item_id) {
      throw new AppError("validation_failed", "原活动的分场签到未连接日程，请重新连接后再复制");
    }
  }
  return Object.fromEntries(
    Object.entries(links).map(([slot, previous]) => {
      const id = replacements.get(previous.toLowerCase());
      if (!id) {
        throw new AppError(
          "validation_failed",
          "原活动的板块连接已失效，请在原活动中重新连接后再复制",
        );
      }
      return [slot, id] as const;
    }),
  );
}

export async function copyRows(tx: Transaction, sourceId: string, eventId: string): Promise<Row[]> {
  const source = await sourceSettings(tx, sourceId);
  // 先为每个实例分配新编号，支持多个同类板块和指向列表后方的连接。
  const ids = source.map(() => randomUUID()).sort();
  const replacements = new Map(source.map((row, index) => [row.id, ids[index]!]));
  const now = new Date();
  const rows = source.map((row, index) => {
    const module = moduleOf(row.kind);
    return {
      id: ids[index]!,
      eventId,
      kind: module.kind,
      kindVersion: module.version,
      title: copyLabel(row.title, module.title),
      open: initialOpening(blockDefinition(module.kind).engine, row.open),
      links: redirect(row, replacements),
      config: parse(module.config, copySettings(module.kind, row.config, row.links)),
      state: module.initialState(),
      version: 0,
      createdAt: now,
      updatedAt: now,
    };
  });
  for (const row of rows) wire(moduleOf(row.kind), row.config, row.links, rows);
  return rows;
}
