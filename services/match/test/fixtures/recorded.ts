import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { vi } from "vitest";
import type { JournalRecord } from "../../src/journal";
import { batch } from "../../src/journal/validate";
import { sample } from "./discovery";

export function recorded() {
  // 所有读写均在内存，沿用发现页样例的同场事实与排序。
  const state = sample({} as Db);
  const { s, journal } = state;
  const rows: JournalRecord[] = [];
  const save = vi.spyOn(journal, "save").mockImplementation(async (entries) => {
    const records = batch(entries).map((item) => ({ ...item, reaction: null, createdAt: s.at }));
    rows.push(...records);
    return records;
  });
  vi.spyOn(journal, "recent").mockResolvedValue(rows);
  vi.spyOn(journal, "read").mockImplementation(
    async (_, _event, id) => rows.find((row) => row.recommendationId === id) ?? null,
  );
  vi.spyOn(journal, "excluded").mockResolvedValue(new Set());
  vi.spyOn(journal, "session").mockImplementation(async (actor, event, id) =>
    rows.filter((row) => row.viewerId === actor && row.eventId === event && row.sessionId === id),
  );
  vi.spyOn(journal, "recordUsage").mockImplementation(async () => randomUUID());
  return { ...state, rows, save };
}
