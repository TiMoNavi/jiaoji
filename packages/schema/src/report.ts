/** 主办方的统计和导出（18 第 6 节）。只有总数和本场记录，没有联系方式。 */
import { z } from "zod";

export const ReportSection = z.object({
  title: z.string(),
  metrics: z.array(z.object({ label: z.string(), value: z.string() })),
});
export type ReportSection = z.infer<typeof ReportSection>;

export const ReportTable = z.object({
  name: z.string(),
  columns: z.array(z.string()),
  rows: z.array(z.array(z.string())),
});
export type ReportTable = z.infer<typeof ReportTable>;

export const EventReport = z.object({
  sections: z.array(ReportSection),
  /** 可以导出的表名 */
  tables: z.array(z.string()),
});
export type EventReport = z.infer<typeof EventReport>;
