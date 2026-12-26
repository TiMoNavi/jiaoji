import type { Db } from "@jiaoji/db";
import type { ChangeEventNeed, CreateEventNeed, OwnNeeds, StopEventNeed } from "@jiaoji/schema";
import {
  access,
  defaultVisibility,
  lockOwner,
  protectNeeds,
  type NeedSources,
  type NeedScope,
} from "./access";
import { memberList, personalList, ranking } from "./read";
import { add, revise, type NeedTransaction } from "./write";

export function createNeedsService(
  db: Db,
  sources: NeedSources,
  clock: () => Date = () => new Date(),
) {
  function write<T>(
    userId: string,
    eventId: string,
    run: (tx: NeedTransaction, scope: NeedScope) => Promise<T>,
  ) {
    return protectNeeds(() =>
      db.transaction(async (tx) => {
        await lockOwner(tx, userId);
        const scope = await access(sources, userId, eventId);
        return run(tx, scope);
      }),
    );
  }

  const own = (actor: string, event: string): Promise<OwnNeeds> =>
    protectNeeds(async () => {
      const scope = await access(sources, actor, event);
      const initial = await defaultVisibility(sources, event);
      return { default_visibility: initial, ...(await personalList(db, scope, clock)) };
    });
  const member = (actor: string, event: string, id: string) =>
    protectNeeds(async () => memberList(db, await access(sources, actor, event, [id]), id, clock));
  const evidence = (actor: string, event: string, ids: string[]) =>
    protectNeeds(async () => ranking(db, await access(sources, actor, event, ids), ids, clock));
  const create = (actor: string, event: string, input: CreateEventNeed) =>
    write(actor, event, (tx, scope) => add(tx, scope, input, sources, clock));
  const update = (actor: string, event: string, id: string, input: ChangeEventNeed) =>
    write(actor, event, (tx, scope) => revise(tx, scope, id, input, false, clock));
  const stop = (actor: string, event: string, id: string, input: StopEventNeed) =>
    write(actor, event, (tx, scope) => revise(tx, scope, id, input, true, clock));
  return { own, member, evidence, create, update, stop };
}

export type NeedsService = ReturnType<typeof createNeedsService>;
