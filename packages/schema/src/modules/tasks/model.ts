import { z } from "zod";
import { Uuid, IsoDateTime } from "../../common";
import { opening, orderedWindow } from "../../opening-window";
export const TaskItem = z.object({
  id: Uuid,
  title: z.string().trim().min(1).max(40),
  description: z.string().trim().max(200),
  /** self：本人点完成；code：输入现场公布的口令；organizer：由管理者或现场工作人员确认 */
  verify: z.enum(["self", "code", "organizer"]),
});
export type TaskItem = z.infer<typeof TaskItem>;

export const TasksConfig = z
  .object({
    tasks: z.array(TaskItem).max(30),
    opens_at: opening,
    closes_at: IsoDateTime.nullable(),
  })
  .refine(orderedWindow, { message: "打卡截止时间要晚于开放时间", path: ["closes_at"] });
export type TasksConfig = z.infer<typeof TasksConfig>;

export interface TasksData {
  /** 本人完成的任务 → 完成时间 */
  done: Record<string, string>;
  /** 管理者或现场工作人员可在开放期间查看口令 */
  codes?: Record<string, string>;
  /** 管理者或现场工作人员可查看做过任务的成员 */
  progress?: { user_id: string; name: string; done: string[] }[];
}
