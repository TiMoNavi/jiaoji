/**
 * 单进程部署时的活动模块装配：对话、画像发布状态、账号名片没传的就用同一个库里的实现。
 * 独立部署的活动服务（services/event）没有这些默认值，只能传远程客户端。
 */
import { createConversations } from "@jiaoji/agent/public";
import type { Db } from "@jiaoji/db";
import { createEventModule as createModule } from "@jiaoji/event";
import { createPlazaService as createPlaza } from "@jiaoji/event/plaza";
import { createEventApi as createApi } from "@jiaoji/event/public";
import { createEventService as createService } from "@jiaoji/event/service";
import { createEventTools as createTools } from "@jiaoji/event/tools";
import { createPublicationReader } from "@jiaoji/profile/public";
import { localCards } from "./identity";

export type { EventAuthentication } from "@jiaoji/event";

const publicationsOf = (db: Db) => ({
  async publishedUserIds({ ids }: { ids: string[] }) {
    return { ids: [...(await createPublicationReader(db).publishedUserIds(ids))] };
  },
});

type ServiceArgs = Parameters<typeof createService>;

export function createEventService(
  db: Db,
  clock?: ServiceArgs[1],
  objects?: ServiceArgs[2],
  conversations: ServiceArgs[3] = createConversations(db),
  publications: ServiceArgs[4] = publicationsOf(db),
  cards: ServiceArgs[5] = localCards(db),
) {
  return createService(db, clock, objects, conversations, publications, cards);
}

export function createEventTools(
  db: Db,
  service: Parameters<typeof createTools>[1],
  clock?: Parameters<typeof createTools>[2],
  conversations: Parameters<typeof createTools>[3] = createConversations(db),
) {
  return createTools(db, service, clock, conversations);
}

type ModuleOptions = Parameters<typeof createModule>[3];
type Optional = "conversations" | "publications" | "cards";

export function createEventModule(
  db: Db,
  authenticate: Parameters<typeof createModule>[1],
  origin: string,
  options: Omit<ModuleOptions, Optional> & Partial<Pick<ModuleOptions, Optional>> = {},
) {
  return createModule(db, authenticate, origin, {
    ...options,
    conversations: options.conversations ?? createConversations(db),
    publications: options.publications ?? publicationsOf(db),
    cards: options.cards ?? localCards(db),
  });
}

type PlazaOptions = Parameters<typeof createPlaza>[1];

export function createPlazaService(
  db: Db,
  options: Omit<PlazaOptions, "cards"> & Partial<Pick<PlazaOptions, "cards">> = {},
) {
  return createPlaza(db, { ...options, cards: options.cards ?? localCards(db) });
}

export function createEventApi(
  db: Db,
  service: Parameters<typeof createApi>[1] = createEventService(db),
) {
  return createApi(db, service);
}
