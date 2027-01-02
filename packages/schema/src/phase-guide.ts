import { z } from "zod";
import { ActivityKind } from "./activity";
import { Uuid } from "./common";
import { templateIds, widgetIds } from "./generated/extensions/catalog";
import { PhaseLimits } from "./extension-contracts";

export const PhaseProp = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/);
export const EventTemplateId = z.enum(templateIds);
export type EventTemplateId = z.infer<typeof EventTemplateId>;

export const EntranceKind = z.enum([...ActivityKind.options, ...widgetIds]);
const target = z.enum([
  ...EntranceKind.options,
  "profile",
  "recommend",
  "inbox",
  "connections",
  "announcement",
  "recap",
  "info",
  "registration",
  "materials",
  "members",
]);
const prompt = z.object({
  label: z.string().trim().min(1).max(32),
  target,
  activity_id: Uuid.optional(),
});

/** 推荐目标另存于 EventPhase.goal。主线只能指向已知入口，不能直接指定地址或写操作。 */
export const PhaseGuide = z.object({
  headline: z.string().trim().min(1).max(40),
  steps: z.array(prompt).max(PhaseLimits.maxSteps),
  button: prompt,
  focus: z.array(EntranceKind).max(32),
  focus_ids: z.array(Uuid).max(40).optional(),
  via: z.enum(["discover", "talk", "team"]),
});
export type PhaseGuide = z.infer<typeof PhaseGuide>;
