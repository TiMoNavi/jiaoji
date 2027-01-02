import { z } from "zod";
import { Uuid, IsoDateTime } from "./common";
import { PhaseLimits } from "./extension-contracts";
import { EventPhase } from "./lens";
import { PhaseGuide, EventTemplateId, PhaseProp } from "./phase-guide";

const timeZone = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("zh-CN", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, "请选择有效的活动时区");
const revision = z.int().nonnegative();
const configured = EventPhase.extend({
  prop: PhaseProp.optional(),
  label: z.string().trim().min(1).max(20),
  goal: z.string().trim().min(1).max(60),
  guide: PhaseGuide,
});

export const SavePhaseSchedule = z.strictObject({
  revision,
  time_zone: timeZone,
  template_id: EventTemplateId,
  phases: z.array(configured).min(PhaseLimits.min).max(PhaseLimits.max),
  confirm_current: EventPhase.shape.id.optional(),
  confirm_upgrade: z.boolean().optional(),
});
export type SavePhaseSchedule = z.infer<typeof SavePhaseSchedule>;

export const SwitchEventPhase = z.strictObject({
  revision,
  /** null 恢复自动。 */
  phase_id: EventPhase.shape.id.nullable(),
});
export type SwitchEventPhase = z.infer<typeof SwitchEventPhase>;

export const PhaseSchedule = z.object({
  event_id: Uuid,
  template_id: EventTemplateId,
  time_zone: timeZone,
  revision,
  profile_version: z.int().nonnegative(),
  phases: z.array(EventPhase).min(1).max(12),
  legacy: z.boolean(),
  upgrade_note: z.string().max(200).optional(),
  upgrade_preview: z.array(configured).min(PhaseLimits.min).max(PhaseLimits.max).optional(),
  current_phase: EventPhase.shape.id.nullable(),
  manual_phase: EventPhase.shape.id.nullable(),
  next_at: IsoDateTime.nullable(),
  in_gap: z.boolean(),
  ended: z.boolean(),
});
export type PhaseSchedule = z.infer<typeof PhaseSchedule>;
