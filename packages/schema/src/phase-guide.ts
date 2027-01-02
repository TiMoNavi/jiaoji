import { z } from "zod";
import { ActivityKind } from "./activity";
import { EventKind } from "./common";

export const EventTemplateId = z.enum([...EventKind.options, "academy"]);
export type EventTemplateId = z.infer<typeof EventTemplateId>;

const entrance = z.enum([...ActivityKind.options, "plaza"]);
const target = z.enum([
  ...entrance.options,
  "profile",
  "recommend",
  "inbox",
  "connections",
  "album",
  "announcement",
  "feedback",
  "recap",
  "info",
  "registration",
  "materials",
  "members",
  "icebreaker",
]);
const prompt = z.object({ label: z.string().trim().min(1).max(32), target });

/** 推荐目标另存于 EventPhase.goal。主线只能指向已知入口，不能直接指定地址或写操作。 */
export const PhaseGuide = z.object({
  headline: z.string().trim().min(1).max(40),
  steps: z.tuple([prompt, prompt, prompt]),
  button: prompt,
  focus: z.array(entrance).max(8),
  via: z.enum(["discover", "talk", "team"]),
});
export type PhaseGuide = z.infer<typeof PhaseGuide>;
