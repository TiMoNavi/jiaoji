import { z } from "zod";
import { ImageRef, Uuid } from "./common";
import { DiscoveryActivityCard } from "./discovery-activity";
import { EventPhase } from "./lens";
import { MatchPersonCard } from "./match-card";
export { MatchPersonCard, matchPersonCard, matchCardText } from "./match-card";

const audience = {
  checked_in: z.literal("1").optional(),
  unteamed: z.literal("1").optional(),
};

/** 签到和组队只缩小本场范围，不允许指定人员或自由文本。 */
export const DiscoveryQuery = z.strictObject({
  ...audience,
  direction: z.union([Uuid, z.literal("interest")]).optional(),
});
export type DiscoveryQuery = z.infer<typeof DiscoveryQuery>;

export const TeamSearch = z.strictObject({
  ...audience,
  gap: z.coerce.number().int().min(0).max(7).optional(),
});
export type TeamSearch = z.infer<typeof TeamSearch>;

export const DiscoveryReaction = z.strictObject({
  reaction: z.enum(["skip", "known", "interested"]),
});
export type DiscoveryReaction = z.infer<typeof DiscoveryReaction>;

/** 卡片点进详情使用本场编号、人物编号及推荐号。只有当前可复看的介绍能发起联系。 */
export const DiscoveryPerson = z.strictObject({
  id: Uuid,
  display_name: z.string().min(1),
  card: MatchPersonCard.optional(),
  recommendation_id: Uuid,
  kind: z.enum(["mutual", "help", "interest", "review", "member"]),
  reason: z.string().min(1),
});
export type DiscoveryPerson = z.infer<typeof DiscoveryPerson>;

export const DiscoveryFeed = z.strictObject({
  event_id: Uuid,
  phase_id: EventPhase.shape.id.nullable(),
  phase_version: z.int().nonnegative(),
  ended: z.boolean(),
  paused: z.boolean(),
  items: z
    .array(
      z.discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("person"), person: DiscoveryPerson }),
        ...DiscoveryActivityCard.options,
      ]),
    )
    .max(10),
});
export type DiscoveryFeed = z.infer<typeof DiscoveryFeed>;

/** GET /match/events/:eventId/planet。点开时用本场推荐号复核，名单不交付整份资料。 */
export const planetPath = (eventId: string) => "/match/events/" + eventId + "/planet";
export const PlanetPerson = z.strictObject({
  id: Uuid,
  recommendation_id: Uuid,
  display_name: z.string().min(1).max(40),
  avatar: ImageRef.optional(),
});
export type PlanetPerson = z.infer<typeof PlanetPerson>;
export const PlanetPeople = z
  .strictObject({
    event_id: Uuid,
    visible: z.boolean(),
    paused: z.boolean(),
    items: z.array(PlanetPerson).max(24),
  })
  .refine((data) => !data.items.length || (data.visible && !data.paused), {
    message: "名单不可见或暂停推荐时不能展示成员",
  });
export type PlanetPeople = z.infer<typeof PlanetPeople>;
