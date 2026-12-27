import { z } from "zod";

/** 仅本人可改的曝光保护，UTC 当日个人上限可清除；免打扰持续到本人解除。 */
export const SetExposurePreferences = z.strictObject({
  quiet: z.boolean(),
  max_intros_today: z.int().min(0).max(12).nullable(),
});
export type SetExposurePreferences = z.infer<typeof SetExposurePreferences>;
export const ExposurePreferences = SetExposurePreferences.extend({ time_zone: z.literal("UTC") });
export type ExposurePreferences = z.infer<typeof ExposurePreferences>;
