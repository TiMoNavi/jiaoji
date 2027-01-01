import { z } from "zod";

/** 第一次发布时保存当时的场景和天空色。旧海报没有这项，继续沿用原设计。 */
const skyColor = z.string().regex(/^#[0-9a-f]{6}$/i);
export const EventArtwork = z.strictObject({
  scene: z.string().regex(/^scene-[a-z0-9][a-z0-9_-]{0,39}$/),
  colors: z.tuple([skyColor, skyColor, skyColor]),
});
export type EventArtwork = z.infer<typeof EventArtwork>;
