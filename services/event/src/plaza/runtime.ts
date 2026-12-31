import type { Db } from "@jiaoji/db";
import type { CardReader, ObjectStore } from "@jiaoji/server";
import type { EventSignups } from "../service";
import type { InternalApi, PlazaAuthor, SIGNUP_INTERNAL } from "@jiaoji/schema";
import type { PostTransaction } from "./types";

type Standing = InternalApi<typeof SIGNUP_INTERNAL>["standing"];
export type PlazaSignups = EventSignups & {
  standing?: (input: Parameters<Standing>[0], tx?: PostTransaction) => ReturnType<Standing>;
};

export function createPlazaRuntime(
  db: Db,
  {
    clock = () => new Date(),
    objects,
    cards: cardsOf,
    signups,
  }: {
    clock?: () => Date;
    objects?: ObjectStore;
    cards: CardReader;
    signups: PlazaSignups;
  },
) {
  const unknownAuthor: PlazaAuthor = { handle: null, display_name: "已离开的人", role: "member" };
  return { db, clock, objects, cardsOf, signups, unknownAuthor };
}

export type PlazaRuntime = ReturnType<typeof createPlazaRuntime> & {
  instanceId?: string;
  viaAlbum?: boolean;
};
