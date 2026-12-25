/**
 * 单进程部署时的画像模块装配：没传的依赖用同一个库里的实现。
 * 独立部署的画像服务（services/profile）没有这些默认值。
 */
import { createConversations } from "@jiaoji/agent/public";
import { createConnectionReader } from "@jiaoji/contact/public";
import type { Db } from "@jiaoji/db";
import { createMembershipReader } from "@jiaoji/event/public";
import { createMaterialApi } from "@jiaoji/material/public";
import { createProfileModule as createModule } from "@jiaoji/profile";
import {
  createProfileApi as createApi,
  createPublishedPageReader as createPageReader,
} from "@jiaoji/profile/public";
import { createProfileService as createService } from "@jiaoji/profile/service";
import { createProfileTools as createTools } from "@jiaoji/profile/tools";
import { localDirectory } from "./identity";

type ServiceOptions = Parameters<typeof createService>[1];
type Local = "conversations" | "identity" | "materials";
export type LocalServiceOptions = Omit<ServiceOptions, Local> &
  Partial<Pick<ServiceOptions, Local>>;

const filled = (db: Db, options: LocalServiceOptions): ServiceOptions => ({
  ...options,
  conversations: options.conversations ?? createConversations(db),
  identity: options.identity ?? localDirectory(db),
  materials: options.materials ?? createMaterialApi(db),
});

export function createProfileService(db: Db, options: LocalServiceOptions = {}) {
  return createService(db, filled(db, options));
}

export function createProfileTools(
  db: Db,
  service: Parameters<typeof createTools>[1],
  conversations: Parameters<typeof createTools>[2] = createConversations(db),
) {
  return createTools(db, service, conversations);
}

type ModuleOptions = Parameters<typeof createModule>[3];
type Remote = Local | "contacts" | "events";

export function createProfileModule(
  db: Db,
  authenticate: Parameters<typeof createModule>[1],
  origin: string,
  options: Omit<ModuleOptions, Remote> & Partial<Pick<ModuleOptions, Remote>> = {},
) {
  const membership = createMembershipReader(db);
  const connections = createConnectionReader(db);
  return createModule(db, authenticate, origin, {
    ...options,
    ...filled(db, options),
    contacts: options.contacts ?? {
      connected: async ({ a, b }) => ({ connected: await connections.connected(a, b) }),
    },
    events: options.events ?? {
      sharedEvent: async ({ a, b }) => ({ event_id: await membership.sharedEvent(a, b) }),
    },
  });
}

export function createPublishedPageReader(db: Db) {
  return createPageReader(db, filled(db, {}));
}

export function createProfileApi(
  db: Db,
  { page = createPublishedPageReader(db), clock }: Partial<Parameters<typeof createApi>[1]> = {},
) {
  return createApi(db, { page, clock });
}
