import type { Db } from "@jiaoji/db";
import type { eventPosts, eventPostReports } from "../db";

export type PostRow = typeof eventPosts.$inferSelect;
export type ReportRow = typeof eventPostReports.$inferSelect;
export type PostTransaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
