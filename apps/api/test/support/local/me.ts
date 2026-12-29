/**
 * 测试用：个人主页拼装和访谈头像，依赖换成同一个库里的实现。
 * 生产里 core 不连数据库，全部经内部接口（src/main.ts）。
 */
import { confirmAvatarTool, createConversations } from "@jiaoji/agent/public";
import { createContactApi } from "@jiaoji/contact/public";
import type { Db } from "@jiaoji/db";
import { createEventApi, localSignups } from "./events";
import { createIdentityApi } from "@jiaoji/identity/account/public";
import { createMeModule as createModule } from "../../../src/me";
import { createInterviewAvatar as createAvatar } from "../../../src/me/interview-avatar";
import { createProfileApi } from "./profile";

type Options = Partial<Parameters<typeof createModule>[2]> & { contactKey?: string };

export function createMeModule(
  db: Db,
  authenticate: Parameters<typeof createModule>[0],
  origin: string,
  { contactKey, ...options }: Options = {},
) {
  const signups = localSignups(db, options.clock);
  const identity = options.identity ?? createIdentityApi(db);
  return createModule(authenticate, origin, {
    ...options,
    contacts:
      options.contacts ??
      createContactApi(db, contactKey!, {
        identity,
        signups,
        events: createEventApi(db),
        clock: options.clock,
      }),
    profiles: options.profiles ?? createProfileApi(db, { clock: options.clock }),
    identity,
    signups: options.signups ?? signups,
  });
}

export function createInterviewAvatar(
  db: Db,
  authenticate: Parameters<typeof createAvatar>[0],
  origin: string,
  read: Parameters<typeof createAvatar>[2],
  save: Parameters<typeof createAvatar>[3],
  chats: Parameters<typeof createAvatar>[4] = createConversations(db),
) {
  return {
    ...createAvatar(authenticate, origin, read, save, chats),
    tool: confirmAvatarTool(chats, read),
  };
}
