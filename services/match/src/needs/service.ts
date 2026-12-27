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

type ChangeHandler = (eventId: string) => Promise<void>;
function writer(db: Db, sources: NeedSources, onChange?: ChangeHandler) {
  return async function write<T>(
    userId: string,
    eventId: string,
    run: (tx: NeedTransaction, scope: NeedScope) => Promise<T>,
  ) {
    const saved = await protectNeeds(() =>
      db.transaction(async (tx) => {
        await lockOwner(tx, userId);
        const scope = await access(sources, userId, eventId);
        return run(tx, scope);
      }),
    );
    // 写入已提交。缓存故障不能把成功保存误报成失败，下一次仍按实时资料重新计算。
    if (onChange)
      await onChange(eventId).catch(() => console.warn("本场需要已保存，推荐预计算暂不可用"));
    return saved;
  };
}

export function createNeedsService(
  db: Db,
  sources: NeedSources,
  clock: () => Date = () => new Date(),
  onChange?: ChangeHandler,
) {
  const write = writer(db, sources, onChange);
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
