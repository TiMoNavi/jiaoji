import type { AgeBand } from "@jiaoji/schema";
import {
  type IDENTITY_INTERNAL,
  type InternalApi,
  type MaterialStatus as MaterialStatusSchema,
} from "@jiaoji/schema";
import type { materials } from "../db";
import type { z } from "zod";
import type { Db } from "@jiaoji/db";

export type MaterialOwner = { userId: string; ageBand?: AgeBand };

export type Row = typeof materials.$inferSelect;

export type MaterialStatus = z.infer<typeof MaterialStatusSchema>;

export type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type Job = { id: string };

/** 材料模块对账号的全部需要：状态、年龄段、主页短名 */
export type MaterialIdentity = Pick<InternalApi<typeof IDENTITY_INTERNAL>, "cards">;
