import { and, eq, isNull } from "drizzle-orm";
import { AppError } from "@jiaoji/server";
import {
  creationCard,
  EMPTY_EVENT_INFO,
  eventTemplate,
  EventTemplateId,
  type EventCreate,
} from "@jiaoji/schema";
import { events } from "../db";
import { lockedRow } from "../service/access";
import type { EventRow, Transaction } from "../service/types";
import { latestProfile } from "../service/profile";
import { templateDraft } from "./definitions";

type Reservation = { row: EventRow; retry: boolean };

function conflict(): never {
  throw new AppError("conflict", "这个操作编号已经用过，请回到原草稿，或换一个编号新建");
}

async function reserve(tx: Transaction, values: typeof events.$inferInsert): Promise<Reservation> {
  const [created] = await tx.insert(events).values(values).onConflictDoNothing().returning();
  if (created) return { row: created, retry: false };
  const prior = values.setupRequest
    ? eq(events.setupRequest, values.setupRequest)
    : and(
        eq(events.setupSourceId, values.setupSourceId!),
        isNull(events.setupRequest),
        eq(events.setupPending, true),
      );
  const [row] = await tx
    .select()
    .from(events)
    .where(and(eq(events.createdBy, values.createdBy), prior));
  if (
    !row ||
    row.setupSourceId !== (values.setupSourceId ?? null) ||
    row.templateId !== values.templateId ||
    row.info.competition_entry !== values.info?.competition_entry
  )
    conflict();
  return { row, retry: true };
}

export function reserveTemplate(tx: Transaction, userId: string, input: EventCreate) {
  if (!input.template_id || !input.request_id)
    throw new AppError("validation_failed", "请选择模板并提供操作编号");
  if (input.competition_entry && !creationCard(eventTemplate(input.template_id)).competition)
    throw new AppError("validation_failed", "这个模板没有参赛方式，请重新选择活动类型");
  return reserve(tx, templateDraft(userId, input.template_id, input.request_id, input));
}

export function templateOf(row: EventRow) {
  return row.templateId ?? EventTemplateId.parse(row.kind);
}

function copyVisibility(preferences: EventRow["settings"]["entrances"]) {
  if (!preferences) return {};
  // 不把旧场的实例号或用户填写的标题带进新场。
  const { profile, people, hidden } = preferences;
  return { entrances: { profile, people, hidden } };
}

export async function reserveCopy(
  tx: Transaction,
  userId: string,
  eventId: string,
  request?: string,
) {
  const source = await lockedRow(tx, eventId);
  if (source.createdBy !== userId) throw new AppError("forbidden", "只有创建者能复制活动");
  if (source.setupPending) throw new AppError("conflict", "请先完成原草稿的配置");
  const profile = await latestProfile(tx, eventId);
  // 只复制可复用的设置。旧文案可能含讲者、会场、链接、联系方式或时间。
  const title = source.info.title.slice(0, 36) + "（复制）";
  const { capacity, competition_entry } = source.info;
  return reserve(tx, {
    info: { ...EMPTY_EVENT_INFO, title, capacity, competition_entry },
    kind: source.kind,
    templateId: profile?.template_id ?? templateOf(source),
    setupSourceId: eventId,
    setupRequest: request,
    setupPending: true,
    joinPolicy: source.joinPolicy,
    peopleVisibility: source.peopleVisibility,
    settings: {
      plaza: source.settings.plaza,
      album: source.settings.album,
      ...copyVisibility(source.settings.entrances),
    },
    createdBy: userId,
  });
}
