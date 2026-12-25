/**
 * 测试用：把各服务的删除处理跑在同一个库上，核对账号注销（13 第 7.3 节）删得干净。
 * 生产里每个服务在自己的 main.ts 里起自己的消费组。
 */
import type { Db } from "@jiaoji/db";
import { createConsumer, type EventTx } from "@jiaoji/service-kit";
import type { Redis } from "ioredis";
import { eraseIdentity, isDeleting } from "@jiaoji/identity/account/public";
import { eraseConversations } from "@jiaoji/agent/public";
import { eraseContacts } from "@jiaoji/contact/public";
import { eraseActivityData, removeEventActivities } from "@jiaoji/activity/public";
import { eraseEventContent } from "@jiaoji/event/public";
import { eraseMaterials } from "@jiaoji/material/public";
import { eraseOnboarding } from "@jiaoji/onboarding/public";
import { eraseProfile } from "@jiaoji/profile/public";
import { eraseSignups } from "@jiaoji/signup/public";

export interface ErasureStorage {
  /** 材料的私有桶；没有材料功能的环境传 null */
  materials: { delete: (key: string) => Promise<unknown> } | null;
  /** 广场图片所在的对象存储 */
  objects: { delete: (keys: string[]) => Promise<unknown> } | null;
}

export function erasers({ materials, objects }: ErasureStorage) {
  return {
    "identity-erase": eraseIdentity,
    "profile-erase": eraseProfile,
    "onboarding-erase": eraseOnboarding,
    "signup-erase": eraseSignups,
    "contact-erase": eraseContacts,
    "agent-erase": eraseConversations,
    "activity-erase": eraseActivityData,
    "event-erase": (tx: EventTx, userId: string) => eraseEventContent(tx, objects, userId),
    "material-erase": (tx: EventTx, userId: string) =>
      eraseMaterials(
        tx,
        materials ?? {
          delete: async () => {
            throw new Error("没有配置材料存储，原件删不掉");
          },
        },
        userId,
      ),
  };
}

export function createErasureConsumers(
  options: {
    db: Db;
    redis: Redis;
    stream?: string;
    /** 只跑本进程开启的模块的消费者 */
    enabled?: (service: string) => boolean;
    /** 账号单独部署时经内部接口确认账号确实在注销中 */
    deleting?: (userId: string) => Promise<boolean>;
  } & ErasureStorage,
) {
  const { db, redis, stream, enabled = () => true, deleting } = options;
  const mine = Object.entries(erasers(options)).filter(([name]) =>
    enabled(name.replace("-erase", "")),
  );
  return mine.map(([name, erase]) =>
    createConsumer({
      db,
      redis,
      stream,
      name,
      handlers: {
        "account.deletion_requested": async ({ payload }, tx) => {
          // 账号不在“注销中”就什么都不删
          const confirmed = deleting
            ? await deleting(payload.user_id)
            : await isDeleting(tx, payload.user_id);
          if (confirmed) await erase(tx, payload.user_id);
        },
        ...(name === "activity-erase"
          ? {
              "event.deleted": async ({ payload }, tx) => {
                await removeEventActivities(tx, payload.event_id);
              },
            }
          : {}),
      },
    }),
  );
}
